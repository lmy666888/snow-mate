/** Generates a fictional ski day with sensor errors. The true values are
 * returned apart from the sensor data, so that the analysis cannot see them.
 * Used by tests and by the script that writes the demo day. Not exported from
 * the package index. */
import { localMap, pressureAt } from "./geo";
import { motionReducer } from "./motion";
import type { GpsFix, PhoneMotion, PressureSample, RideInput } from "./types";
type XY = [number, number];
const HZ = 25,
  DT = 1 / HZ,
  G = 9.80665;

export interface Route {
  lift: XY;
  baseM: number;
  riseM: number;
  /** Bends of the piste as [share of the way down, metres to the side]. */
  via: XY[];
}
/** An invented mountain. The origin lies in the open Pacific. */
export const ORIGIN = { lat: 45, lon: -150 };
export const ROUTES: Record<string, Route> = {
  larch: {
    lift: [250, 1500],
    baseM: 1400,
    riseM: 430,
    via: [
      [0.2, 420],
      [0.5, -480],
      [0.78, 330],
    ],
  },
  ridge: {
    lift: [-900, 1300],
    baseM: 1400,
    riseM: 470,
    via: [
      [0.18, -380],
      [0.45, 420],
      [0.75, -430],
    ],
  },
  bowl: {
    lift: [1300, 1000],
    baseM: 1400,
    riseM: 450,
    via: [
      [0.22, 460],
      [0.52, -330],
      [0.8, 380],
    ],
  },
};
export type Step =
  | {
      kind: "still";
      seconds: number;
      /** Slow wander of the GPS position in metres. */
      drift?: number;
      /** Poor reception under a roof. */
      indoor?: boolean;
      /** Hands on the phone although nobody is going anywhere. */
      fidget?: boolean;
      dropPhone?: boolean;
    }
  | { kind: "walk"; metres: number; up?: number }
  | {
      kind: "lift";
      route: string;
      down?: boolean;
      stopS?: number;
      /** Share of the way where the signal is lost, and for how long. */
      gap?: [number, number];
    }
  | {
      kind: "run";
      route: string;
      speed: number;
      /** Sideways swing and length of a pair of turns, in metres. */
      swing?: number;
      wave?: number;
      /** 0 for an even rhythm. */
      uneven?: number;
      /** Makes turns to one side longer. */
      lopsided?: number;
      fallAt?: number[];
      jumpAt?: number;
      hardStopAt?: number;
      rest?: { at: number; seconds: number; drift?: number };
      gap?: [number, number];
      /** Side of the piste, in metres. */
      line?: number;
    };
export interface TrueRun {
  distanceM: number;
  dropM: number;
  /** Fastest second. */
  topMps: number;
  falls: number[];
  rests: [number, number][];
  startS: number;
  endS: number;
}
export interface Truth {
  distanceM: number;
  runs: TrueRun[];
  lifts: number;
}
export interface Errors {
  /** Slow offset and quick jitter of the position, in metres. */
  slowM: number;
  quickM: number;
  pressure: boolean;
  motion: boolean;
}
export function random(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}
/** Points down the piste every metre or so. */
function piste({ lift: [lx, ly], via }: Route, line: number): XY[] {
  const length = Math.hypot(lx, ly),
    ux = lx / length,
    uy = ly / length,
    knots: XY[] = [[0, 0], ...via, [1, 0]].map(([s, side]) => [
      lx * (1 - s!) - uy * (side! + line),
      ly * (1 - s!) + ux * (side! + line),
    ]);
  const out: XY[] = [];
  for (let i = 0; i < knots.length - 1; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map(
      (k) => knots[Math.min(knots.length - 1, Math.max(0, i + k))]!,
    ) as [XY, XY, XY, XY];
    for (let n = 0; n < 800; n++) {
      const t = n / 800;
      out.push(
        [0, 1].map(
          (k) =>
            0.5 *
            (2 * b[k]! +
              (c[k]! - a[k]!) * t +
              (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * t * t +
              (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * t ** 3),
        ) as XY,
      );
    }
  }
  out.push(knots.at(-1)!);
  return out;
}

export function generateDay(
  steps: readonly Step[],
  seed: number,
  errors: Partial<Errors> = {},
  origin = ORIGIN,
  /** Sees every motion sample before it is reduced. */
  onMotion?: (sample: PhoneMotion) => void,
): { input: RideInput; truth: Truth } {
  const e: Errors = {
      slowM: 2.5,
      quickM: 0.7,
      pressure: true,
      motion: true,
      ...errors,
    },
    r = random(seed),
    map = localMap(origin.lat, origin.lon),
    gps: GpsFix[] = [],
    pressure: PressureSample[] = [],
    reducer = motionReducer(),
    truth: Truth = { distanceM: 0, runs: [], lifts: 0 };
  let tick = 0,
    x = 0,
    y = 0,
    z = 1400,
    heading = 0,
    old: { v: [number, number, number]; heading: number } = {
      v: [0, 0, 0],
      heading: 0,
    },
    slow: [number, number, number] = [0, 0, 0],
    wander: XY = [0, 0],
    drift = 0,
    indoor = false,
    lostUntil = -1;
  // The phone's angle in the pocket: two fixed turns.
  const tilt = 0.4 + r.next(),
    roll = r.next() * 2;
  const toPhone = ([a, b, c]: [number, number, number]) => {
    const y1 = b * Math.cos(tilt) - c * Math.sin(tilt),
      z1 = b * Math.sin(tilt) + c * Math.cos(tilt);
    return {
      x: a * Math.cos(roll) + z1 * Math.sin(roll),
      y: y1,
      z: -a * Math.sin(roll) + z1 * Math.cos(roll),
    };
  };
  const now = () => tick * DT;
  /** Moves to a place, then lets every sensor see it. */
  function step(
    nx: number,
    ny: number,
    nz: number,
    feel: { shake: number; hit?: number; tumble?: number; air?: boolean },
  ) {
    const v: [number, number, number] = [
      (nx - x) / DT,
      (ny - y) / DT,
      (nz - z) / DT,
    ];
    if (Math.hypot(v[0], v[1]) > 0.8) heading = Math.atan2(v[1], v[0]);
    let turn = heading - old.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / DT;
    [x, y, z] = [nx, ny, nz];
    tick++;
    const timestampUs = Math.round(now() * 1e6);
    if (e.motion) {
      const force = feel.air
        ? ([0, 0, 0.5] as [number, number, number])
        : ([
            limit((v[0] - old.v[0]) / DT, 15),
            limit((v[1] - old.v[1]) / DT, 15),
            limit((v[2] - old.v[2]) / DT, 6) + G + (feel.hit ?? 0),
          ] as [number, number, number]);
      const n = () => r.normal() * feel.shake,
        spin = () => r.normal() * (0.02 + feel.shake * 0.08),
        w = toPhone([
          spin() + (feel.tumble ?? 0),
          spin() + (feel.tumble ?? 0) * 0.6,
          limit(turn, 4) + spin(),
        ]);
      const sample: PhoneMotion = {
        timestampUs,
        acceleration: toPhone([force[0] + n(), force[1] + n(), force[2] + n()]),
        angularVelocity: w,
      };
      reducer.add(sample);
      onMotion?.(sample);
    }
    old = { v, heading };
    if (tick % HZ) return;
    const fade = Math.exp(-1 / 40),
      kick = Math.sqrt(1 - fade * fade),
      size = indoor ? 11 : e.slowM;
    slow = slow.map(
      (s, i) => s * fade + r.normal() * kick * (i === 2 ? 6 : size),
    ) as typeof slow;
    if (drift) {
      wander = wander.map((s) => s + (r.normal() * drift) / 12 - s / 200) as XY;
    } else wander = wander.map((s) => s * 0.9) as XY;
    if (e.pressure)
      pressure.push({
        timestampUs,
        // The weather changes too.
        hPa: pressureAt(z) - now() / 14_400 + r.normal() * 0.02,
      });
    if (now() < lostUntil) return;
    const quick = indoor ? 3 : e.quickM,
      [lat, lon] = map.toLatLon(
        x + slow[0] + wander[0] + r.normal() * quick,
        y + slow[1] + wander[1] + r.normal() * quick,
      );
    gps.push({
      timestampUs,
      lat,
      lon,
      accuracyM: (indoor ? 18 : 4) + r.next() * 3,
      altitudeM: z + slow[2] + r.normal() * 2,
    });
  }
  function still(s: Extract<Step, { kind: "still" }>) {
    drift = s.drift ?? 0;
    indoor = !!s.indoor;
    const ticks = s.seconds * HZ;
    for (let i = 0; i < ticks; i++) {
      const dropped = s.dropPhone && Math.abs(i - ticks / 2) < 10;
      step(x, y, z, {
        shake: s.fidget && Math.sin(i / 180) > 0 ? 0.9 : 0.04,
        ...(dropped && { hit: i === ticks / 2 ? 60 : 0, tumble: 6 }),
      });
    }
    drift = 0;
    indoor = false;
  }
  function walk(to: XY, nz: number, speed = 0.9) {
    const [sx, sy, sz] = [x, y, z],
      length = Math.hypot(to[0] - sx, to[1] - sy, nz - sz),
      ticks = Math.max(1, Math.round((length / speed) * HZ));
    for (let i = 1; i <= ticks; i++) {
      const f = i / ticks;
      step(sx + (to[0] - sx) * f, sy + (to[1] - sy) * f, sz + (nz - sz) * f, {
        shake: 1.6,
      });
    }
  }
  function lift(s: Extract<Step, { kind: "lift" }>) {
    const route = ROUTES[s.route]!,
      top: XY = route.lift,
      from: XY = s.down ? top : [0, 0],
      to: XY = s.down ? [0, 0] : top,
      za = route.baseM + (s.down ? route.riseM : 0),
      zb = route.baseM + (s.down ? 0 : route.riseM);
    walk(from, za);
    const length = Math.hypot(top[0], top[1], route.riseM);
    let way = 0,
      wait = (s.stopS ?? 0) * HZ,
      lost = false;
    while (way < length) {
      const f = way / length;
      if (s.gap && !lost && f > s.gap[0]) {
        lost = true;
        lostUntil = now() + s.gap[1];
      }
      const halted = f > 0.45 && wait > 0;
      if (halted) wait--;
      else way = Math.min(length, way + 4.6 * DT);
      const g = way / length,
        sway = Math.sin(now() * 0.9) * 0.25;
      step(
        from[0] + (to[0] - from[0]) * g + sway,
        from[1] + (to[1] - from[1]) * g,
        za + (zb - za) * g,
        { shake: halted ? 0.06 : 0.18 },
      );
    }
    truth.lifts++;
  }
  function run(s: Extract<Step, { kind: "run" }>) {
    const route = ROUTES[s.route]!,
      path = piste(route, s.line ?? 0),
      swing = s.swing ?? 5,
      falls = [...(s.fallAt ?? [])];
    const lengths = [0];
    path.forEach((p, i) => {
      if (i)
        lengths.push(
          lengths[i - 1]! +
            Math.hypot(p[0] - path[i - 1]![0], p[1] - path[i - 1]![1]),
        );
    });
    const total = lengths.at(-1)!,
      startS = now(),
      result: TrueRun = {
        distanceM: 0,
        dropM: 0,
        topMps: 0,
        falls: [],
        rests: [],
        startS,
        endS: 0,
      };
    let way = 0,
      speed = 0,
      phase = 0,
      wave = s.wave ?? 60,
      k = 0,
      jumped = false,
      braked = false,
      rested = false,
      lost = false;
    let second = { tick, way: 0 };
    const zTop = route.baseM + route.riseM;
    // Glide from the unloading ramp to the piste is short; start where we stand.
    const [ox, oy] = [x - path[0]![0], y - path[0]![1]];
    const move = (feel: Parameters<typeof step>[3]) => {
      while (k < lengths.length - 2 && lengths[k + 1]! < way) k++;
      const f = (way - lengths[k]!) / (lengths[k + 1]! - lengths[k]! || 1),
        a = path[k]!,
        b = path[k + 1]!,
        size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        ease = Math.min(1, way / 60, (total - way) / 60),
        wide = Math.sin(phase),
        side = swing * ease * wide,
        part = way / total,
        fade = Math.max(0, 1 - way / 500),
        nx =
          a[0] + (b[0] - a[0]) * f - ((b[1] - a[1]) / size) * side + ox * fade,
        ny =
          a[1] + (b[1] - a[1]) * f + ((b[0] - a[0]) / size) * side + oy * fade,
        // Rolls in the terrain, but never far uphill.
        nz = zTop - route.riseM * (part + 0.012 * Math.sin(part * 40));
      result.distanceM += Math.hypot(nx - x, ny - y, nz - z);
      result.dropM += Math.max(0, z - nz);
      if (tick - second.tick >= HZ) {
        const pace =
          (result.distanceM - second.way) / (tick - second.tick) / DT;
        result.topMps = Math.max(result.topMps, pace);
        second = { tick, way: result.distanceM };
      }
      step(nx, ny, nz, feel);
    };
    const pause = (seconds: number, wide = 0) => {
      drift = wide;
      for (let i = 0; i < seconds * HZ; i++) step(x, y, z, { shake: 0.05 });
      drift = 0;
    };
    while (way < total - 0.05) {
      const part = way / total;
      if (s.gap && !lost && part > s.gap[0]) {
        lost = true;
        lostUntil = now() + s.gap[1];
      }
      if (falls.length && part > falls[0]!) {
        falls.shift();
        result.falls.push(now());
        for (let i = 0; i < 1.4 * HZ; i++) {
          speed *= 0.88;
          way += speed * DT;
          move({ shake: 3, hit: i === 2 ? 55 : 0, tumble: 5 * (1 - i / 40) });
        }
        speed = 0;
        pause(40);
      }
      if (s.rest && !rested && part > s.rest.at) {
        rested = true;
        while (speed > 0.3) {
          speed -= 2.5 * DT;
          way += speed * DT;
          move({ shake: 1.4 });
        }
        speed = 0;
        const from = now();
        pause(s.rest.seconds, s.rest.drift);
        result.rests.push([from, now()]);
      }
      if (s.hardStopAt && !braked && part > s.hardStopAt) {
        braked = true;
        while (speed > 0.3) {
          speed -= 7 * DT;
          way += Math.max(0, speed) * DT;
          move({ shake: 2.5 });
        }
        speed = 0;
        pause(15);
      }
      if (s.jumpAt && !jumped && part > s.jumpAt) {
        jumped = true;
        for (let i = 0; i < 0.7 * HZ; i++) {
          way += speed * DT;
          move({ shake: 0.1, air: true });
        }
        way += speed * DT;
        move({ shake: 2, hit: 45 });
      }
      const wish = Math.min(
        s.speed * (1 + 0.15 * Math.sin(part * 23 + seed)),
        Math.sqrt(2 * 1.5 * Math.max(0.05, total - way)),
      );
      speed += limit(wish - speed, 1.6 * DT);
      way = Math.min(total, way + speed * DT);
      const before = Math.floor(phase / Math.PI);
      phase += (2 * Math.PI * speed * DT) / wave;
      // Each half turn may be longer or shorter than the last.
      if (Math.floor(phase / Math.PI) !== before)
        wave =
          (s.wave ?? 60) *
          (Math.floor(phase / Math.PI) % 2 ? 1 : 1 + (s.lopsided ?? 0)) *
          Math.min(1.7, Math.max(0.6, 1 + (s.uneven ?? 0.1) * r.normal()));
      move({ shake: 1.4 });
    }
    result.endS = now();
    truth.runs.push(result);
    truth.distanceM += result.distanceM;
  }
  for (const s of steps) {
    if (s.kind === "still") still(s);
    else if (s.kind === "walk") {
      const up = s.up ?? 0;
      walk([x + s.metres, y], z + up, up ? 0.8 : 1.1);
    } else if (s.kind === "lift") lift(s);
    else run(s);
  }
  return {
    input: { origin: "synthetic", gps, pressure, motion: reducer.finish() },
    truth,
  };
}
/** Heights of the invented mountain on a square grid, from the south-west corner. */
export interface Terrain {
  lat: number;
  lon: number;
  cellM: number;
  size: number;
  heights: number[];
}
/** A surface that passes close to every piste, with hills around it. */
export function generateTerrain(): Terrain {
  const size = 128,
    cellM = 50,
    west = -3100,
    south = -2300,
    known: [number, number, number][] = [];
  for (const route of Object.values(ROUTES)) {
    const path = piste(route, 0);
    for (let i = 0; i < path.length; i += 40)
      known.push([
        ...path[i]!,
        route.baseM + route.riseM * (1 - i / (path.length - 1)),
      ]);
  }
  const far = (x: number, y: number) =>
    1400 +
    260 * Math.tanh((y - 200) / 1100) +
    420 * Math.exp(-(((x - 300) / 2400) ** 2) - ((y - 2700) / 1100) ** 2) +
    70 * Math.sin(x / 420 + y / 900) +
    55 * Math.sin(y / 370 - x / 1300);
  const heights: number[] = [];
  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const x = west + column * cellM,
        y = south + row * cellM;
      let sum = 0,
        weights = 0,
        nearest = Infinity;
      for (const [a, b, z] of known) {
        const d = (a - x) ** 2 + (b - y) ** 2,
          w = 1 / (d + 70 ** 2) ** 2;
        sum += w * z;
        weights += w;
        nearest = Math.min(nearest, d);
      }
      const away = 1 - Math.exp(-nearest / 650 ** 2);
      heights.push(Math.round((sum / weights) * (1 - away) + far(x, y) * away));
    }
  const [lat, lon] = localMap(ORIGIN.lat, ORIGIN.lon).toLatLon(west, south);
  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    cellM,
    size,
    heights,
  };
}
const limit = (v: number, max: number) => Math.max(-max, Math.min(max, v));

/** Ten runs, about 30 km. */
export const DEMO_DAY: readonly Step[] = [
  { kind: "still", seconds: 240 },
  { kind: "lift", route: "larch" },
  { kind: "still", seconds: 45 },
  {
    kind: "run",
    route: "larch",
    speed: 7,
    uneven: 0.24,
    lopsided: 0.5,
    wave: 56,
  },
  { kind: "still", seconds: 90, drift: 8 },
  { kind: "lift", route: "larch" },
  { kind: "still", seconds: 30 },
  {
    kind: "run",
    route: "larch",
    speed: 7.8,
    uneven: 0.18,
    lopsided: 0.35,
    line: 75,
  },
  { kind: "still", seconds: 120 },
  { kind: "lift", route: "ridge" },
  { kind: "still", seconds: 40 },
  {
    kind: "run",
    route: "ridge",
    speed: 8,
    uneven: 0.14,
    lopsided: 0.2,
    jumpAt: 0.6,
  },
  { kind: "still", seconds: 80, fidget: true },
  { kind: "lift", route: "ridge", stopS: 95 },
  { kind: "still", seconds: 35 },
  {
    kind: "run",
    route: "ridge",
    speed: 8.6,
    uneven: 0.2,
    lopsided: 0.3,
    line: -85,
    fallAt: [0.55],
  },
  { kind: "still", seconds: 150 },
  { kind: "lift", route: "bowl" },
  { kind: "still", seconds: 30 },
  { kind: "run", route: "bowl", speed: 8.3, uneven: 0.08, lopsided: 0.1 },
  { kind: "walk", metres: 60 },
  { kind: "still", seconds: 2700, indoor: true, fidget: true, drift: 20 },
  { kind: "lift", route: "bowl", gap: [0.4, 55] },
  { kind: "still", seconds: 50 },
  {
    kind: "run",
    route: "bowl",
    speed: 8.8,
    uneven: 0.05,
    lopsided: 0.04,
    line: 85,
  },
  { kind: "still", seconds: 70, drift: 10 },
  { kind: "lift", route: "larch" },
  { kind: "still", seconds: 30 },
  {
    kind: "run",
    route: "larch",
    speed: 8.4,
    uneven: 0.12,
    lopsided: 0.15,
    line: -75,
    gap: [0.42, 35],
  },
  { kind: "still", seconds: 100 },
  { kind: "lift", route: "ridge" },
  { kind: "still", seconds: 45 },
  {
    kind: "run",
    route: "ridge",
    speed: 7.6,
    uneven: 0.1,
    lopsided: 0.12,
    line: 70,
    rest: { at: 0.5, seconds: 600, drift: 25 },
  },
  { kind: "still", seconds: 110, fidget: true },
  { kind: "lift", route: "bowl" },
  { kind: "still", seconds: 30 },
  {
    kind: "run",
    route: "bowl",
    speed: 8.1,
    uneven: 0.16,
    lopsided: 0.25,
    line: -70,
    fallAt: [0.3],
    hardStopAt: 0.7,
  },
  { kind: "still", seconds: 90 },
  { kind: "lift", route: "larch" },
  { kind: "still", seconds: 40 },
  {
    kind: "run",
    route: "larch",
    speed: 7.2,
    uneven: 0.2,
    lopsided: 0.3,
    line: -65,
  },
  { kind: "still", seconds: 300, drift: 15 },
];
