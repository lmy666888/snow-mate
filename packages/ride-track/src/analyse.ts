import { altitudeOf, localMap } from "./geo";
import { demoScorer } from "./score";
import { average, quantile, smoothAxis } from "./smooth";
import {
  RIDE_TRACK_VERSION,
  type ActionSegment,
  type Gap,
  type MotionWindow,
  type PossibleFall,
  type RideDay,
  type RideInput,
  type RunScorer,
  type RunSegment,
  type ScoreFeatures,
  type TrackPoint,
} from "./types";
/** Tuned on generated data only. Real rides will need new values. */
const LIMITS = {
  /** Worse fixes are dropped. */
  accuracyM: 30,
  /** Nobody rides or is carried faster than this; such a jump is an error. */
  jumpMps: 45,
  /** Without a good fix for this long, the signal counts as lost. */
  gapS: 5,
  joltMps2: 3.5,
  /** A climb or descent smaller than this is terrain, not a lift or a run. */
  legM: 25,
  /** The same when the altitude comes from GPS, which wanders far more. */
  gpsLegM: 60,
  slideMps: 2,
  slideS: 5,
  /** Sliding covers at least this much ground in 20 s; drift does not. */
  progressM: 12,
  /** The same, as a multiple of the reported radius: poor reception drifts more. */
  progressRadii: 3,
  stillShake: 0.35,
  stillSpin: 0.25,
};
const S = 1e6;
interface Point extends TrackPoint {
  x: number;
  y: number;
  t: number;
  piece: number;
}

export function analyseDay(
  input: RideInput,
  scorer: RunScorer = demoScorer,
): RideDay {
  const height = altitudes(input),
    motion = [...input.motion].sort((a, b) => a.timestampUs - b.timestampUs),
    points = track(input, height, motion),
    lifts = findLifts(height, points, motion),
    segments: RideDay["segments"] = [];
  const start = height.t[0] ?? 0,
    end = height.t.at(-1) ?? 0;
  lifts.forEach((lift, i) => {
    addRun(i ? lifts[i - 1]!.end : start, lift.start);
    segments.push({
      kind: "lift",
      direction: "up",
      ...base(points.map(carried), lift.start, lift.end),
    });
  });
  addRun(lifts.at(-1)?.end ?? start, end);

  function addRun(from: number, to: number) {
    const part = points.filter((p) => p.t >= from && p.t <= to),
      // A cabin glides so calmly that the phone seems to lie still.
      sliding = streak(part) ?? streak(part.map(carried));
    // Everything between two lifts is one run, however often the rider stopped.
    if (!sliding) return;
    const [a, b] = sliding;
    const drop = descent(height, a, b);
    if (drop < height.legM) return;
    const inside = part.filter((p) => p.t >= a && p.t <= b),
      windows = motion.filter(
        (w) => w.timestampUs >= a * S && w.timestampUs <= b * S,
      );
    if (isCable(inside, windows)) {
      segments.push({
        kind: "lift",
        direction: "down",
        ...base(points.map(carried), a, b),
      });
      return;
    }
    if (!inside.some((p) => p.moving)) return;
    segments.push(
      describeRun(
        inside,
        windows,
        drop,
        base(points, a, b),
        segments.filter((s) => s.kind === "run").length + 1,
        scorer,
      ),
    );
  }
  const runs = segments.filter((s) => s.kind === "run");
  const total = (key: "distanceM" | "dropM" | "movingS") =>
    runs.reduce((sum, r) => sum + r[key], 0);
  return {
    version: RIDE_TRACK_VERSION,
    origin: input.origin,
    distanceM: total("distanceM"),
    dropM: total("dropM"),
    movingS: total("movingS"),
    segments,
  };
}

interface Height {
  t: number[];
  z: number[];
  legM: number;
}
/** Altitude once a second or so: from pressure, or from GPS when there is none. */
function altitudes({ gps, pressure }: RideInput): Height {
  const good = ordered(gps).filter(
      (f) => f.altitudeM !== null && f.accuracyM <= LIMITS.accuracyM,
    ),
    air = ordered(pressure).filter((p) => p.hPa > 300 && p.hPa < 1100);
  if (air.length < 2)
    return {
      t: good.map((f) => f.timestampUs / S),
      z: average(
        good.map((f) => f.altitudeM!),
        30,
      ),
      legM: LIMITS.gpsLegM,
    };
  const t = air.map((p) => p.timestampUs / S),
    z = average(
      air.map((p) => altitudeOf(p.hPa)),
      3,
    ),
    // Pressure gives good differences, GPS the level.
    offset = quantile(
      good.map((f) => f.altitudeM! - at({ t, z, legM: 0 }, f.timestampUs / S)),
      0.5,
    );
  return { t, z: z.map((v) => v + offset), legM: LIMITS.legM };
}
/** Drops samples that are broken or go back in time. */
function ordered<T extends { timestampUs: number }>(samples: readonly T[]) {
  let last = -Infinity;
  return samples.filter((s) => {
    const ok =
      Object.values(s).every((v) => v === null || Number.isFinite(v)) &&
      s.timestampUs > last;
    if (ok) last = s.timestampUs;
    return ok;
  });
}
function indexAt(times: readonly number[], t: number) {
  let a = 0,
    b = times.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (times[m]! < t) a = m + 1;
    else b = m;
  }
  return a;
}
function at({ t, z }: Height, time: number): number {
  if (!t.length) return 0;
  const i = indexAt(t, time);
  if (i === 0) return z[0]!;
  if (i === t.length) return z.at(-1)!;
  const f = (time - t[i - 1]!) / (t[i]! - t[i - 1]!);
  return z[i - 1]! + f * (z[i]! - z[i - 1]!);
}

function track(
  { gps }: RideInput,
  height: Height,
  motion: readonly MotionWindow[],
): Point[] {
  const fixes = ordered(gps).filter(
    (f) =>
      f.accuracyM > 0 &&
      f.accuracyM <= LIMITS.accuracyM &&
      Math.abs(f.lat) <= 90 &&
      Math.abs(f.lon) <= 180,
  );
  if (!fixes.length) return [];
  const map = localMap(fixes[0]!.lat, fixes[0]!.lon),
    pieces: { t: number; x: number; y: number; radius: number }[][] = [];
  for (const f of fixes) {
    const [x, y] = map.toXY(f.lat, f.lon),
      t = f.timestampUs / S,
      last = pieces.at(-1)?.at(-1);
    if (!last || t - last.t > LIMITS.gapS) pieces.push([]);
    else if (
      Math.hypot(x - last.x, y - last.y) >
      LIMITS.jumpMps * (t - last.t) + last.radius
    )
      continue;
    pieces.at(-1)!.push({ t, x, y, radius: f.accuracyM });
  }
  const points: Point[] = [];
  pieces.forEach((piece, n) => {
    const t = piece.map((p) => p.t),
      // Most of the reported radius is a slow offset shared by neighbours.
      error = piece.map((p) => Math.max(0.5, p.radius / 5)),
      east = smoothAxis(
        t,
        piece.map((p) => p.x),
        error,
        LIMITS.joltMps2,
      ),
      north = smoothAxis(
        t,
        piece.map((p) => p.y),
        error,
        LIMITS.joltMps2,
      ),
      climb = t.map((v) => (at(height, v + 2) - at(height, v - 2)) / 4),
      z = t.map((v) => at(height, v));
    t.forEach((time, i) => {
      const [lat, lon] = map.toLatLon(east.p[i]!, north.p[i]!),
        a = indexAt(t, time - 10),
        b = Math.min(t.length - 1, indexAt(t, time + 10)),
        progress = Math.hypot(
          east.p[b]! - east.p[a]!,
          north.p[b]! - north.p[a]!,
        );
      points.push({
        t: time,
        timestampUs: Math.round(time * S),
        x: east.p[i]!,
        y: north.p[i]!,
        lat,
        lon,
        altitudeM: z[i]!,
        speedMps: Math.hypot(east.v[i]!, north.v[i]!, climb[i]!),
        piece: n,
        moving:
          progress / (t[b]! - t[a]! || 1) >=
            (Math.max(
              LIMITS.progressM,
              LIMITS.progressRadii * piece[i]!.radius,
            ) /
              20) *
              (motion.length ? 1 : 2) && !isStill(motion, time),
      });
    });
  });
  return points;
}
const between = (motion: readonly MotionWindow[], a: number, b: number) => {
  const find = (t: number) => {
    let i = 0,
      j = motion.length;
    while (i < j) {
      const m = (i + j) >> 1;
      if (motion[m]!.timestampUs < t * S) i = m + 1;
      else j = m;
    }
    return i;
  };
  return motion.slice(find(a), find(b));
};
const mean = (values: readonly number[]) =>
  values.reduce((a, b) => a + b, 0) / (values.length || 1);
function isStill(motion: readonly MotionWindow[], t: number) {
  const near = between(motion, t - 1.5, t + 1.5);
  return (
    near.length >= 5 &&
    mean(near.map((w) => w.shakeMps2)) < LIMITS.stillShake &&
    mean(near.map((w) => w.spinRadps)) < LIMITS.stillSpin
  );
}

/** Climbs that are carried, not walked. A stopped lift stays one lift. */
function findLifts(
  { t, z, legM }: Height,
  points: readonly Point[],
  motion: readonly MotionWindow[],
) {
  const turns: number[] = [];
  let low = 0,
    high = 0,
    way = 0;
  z.forEach((v, i) => {
    if (v < z[low]!) low = i;
    if (v > z[high]!) high = i;
    if (way <= 0 && v - z[low]! >= legM) {
      turns.push(low);
      way = 1;
      high = i;
    } else if (way >= 0 && z[high]! - v >= legM) {
      turns.push(high);
      way = -1;
      low = i;
    }
  });
  if (way) turns.push(way > 0 ? high : low);
  const lifts: { start: number; end: number }[] = [];
  for (let i = 1; i < turns.length; i++) {
    const a = turns[i - 1]!,
      b = turns[i]!;
    if (z[b]! <= z[a]!) continue;
    let from = a,
      to = b;
    for (let k = a; k <= b; k++) if (z[k]! <= z[a]! + 2) from = k;
    for (let k = b; k >= a; k--) if (z[k]! >= z[b]! - 1.5) to = k;
    const start = t[from]!,
      end = t[to]!,
      speeds = points
        .filter((p) => p.t >= start && p.t <= end && p.speedMps > 0.7)
        .map((p) => p.speedMps),
      shake = quantile(
        between(motion, start, end).map((w) => w.shakeMps2),
        0.5,
      );
    // Walking uphill is slower than any lift and shakes the phone at every step.
    if (
      (speeds.length > 10
        ? quantile(speeds, 0.5) >= 1.5
        : (z[to]! - z[from]!) / (end - start) >= 0.4) &&
      shake < 1.2
    )
      lifts.push({ start, end });
  }
  return lifts;
}
const carried = (p: Point): Point => ({ ...p, moving: p.speedMps > 1 });
/** From the first to the last time the rider kept sliding. */
function streak(points: readonly Point[]): [number, number] | null {
  let since: Point | null = null,
    last: Point | null = null,
    range: [number, number] | null = null;
  for (const p of points) {
    if (!p.moving || p.speedMps < LIMITS.slideMps || last?.piece !== p.piece)
      since = null;
    if (p.moving && p.speedMps >= LIMITS.slideMps) since ??= p;
    last = p;
    if (since && p.t - since.t >= LIMITS.slideS)
      range = [range?.[0] ?? since.t, p.t];
  }
  return range;
}
/** Metres lost, without counting ripples of the sensor. */
function descent(height: Height, a: number, b: number) {
  let top = at(height, a),
    low = top,
    sum = 0;
  for (let i = indexAt(height.t, a); i < height.t.length; i++) {
    if (height.t[i]! > b) break;
    const z = height.z[i]!;
    if (z < low) low = z;
    else if (z > low + 3) {
      sum += top - low;
      top = low = z;
    }
    if (low === top && z > top) top = low = z;
  }
  return sum + top - low;
}
/** Going down in a gondola: straight, steady and calm. */
function isCable(points: readonly Point[], motion: readonly MotionWindow[]) {
  const first = points[0],
    last = points.at(-1);
  if (!first || !last || points.length < 30) return false;
  let length = 0;
  points.forEach((p, i) => {
    if (i) length += Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y);
  });
  const straight = Math.hypot(last.x - first.x, last.y - first.y) / length,
    calm = motion.length
      ? quantile(
          motion.map((w) => w.shakeMps2),
          0.5,
        ) < 0.6
      : true;
  return straight > 0.95 && calm;
}

function base(points: readonly Point[], a: number, b: number) {
  const inside = points.filter((p) => p.t >= a && p.t <= b),
    track: TrackPoint[][] = [],
    gaps: Gap[] = [];
  let last: Point | null = null;
  for (const p of inside) {
    if (last?.piece !== p.piece) {
      if (p.t - (last?.t ?? a) > LIMITS.gapS)
        gaps.push(span(last?.t ?? a, p.t));
      track.push([]);
    }
    const { timestampUs, lat, lon, altitudeM, speedMps, moving } = p;
    track.at(-1)!.push({
      timestampUs,
      lat,
      lon,
      altitudeM,
      speedMps,
      moving,
    });
    last = p;
  }
  if (b - (last?.t ?? a) > LIMITS.gapS) gaps.push(span(last?.t ?? a, b));
  return { ...span(a, b), track, gaps };
}
const span = (a: number, b: number): Gap => ({
  startUs: Math.round(a * S),
  endUs: Math.round(b * S),
});

function describeRun(
  points: readonly Point[],
  motion: readonly MotionWindow[],
  dropM: number,
  place: ReturnType<typeof base>,
  number: number,
  scorer: RunScorer,
): RunSegment {
  let distanceM = 0,
    movingS = 0;
  points.forEach((p, i) => {
    const q = points[i - 1];
    if (!q || q.piece !== p.piece || !(p.moving && q.moving)) return;
    distanceM += Math.hypot(p.x - q.x, p.y - q.y, p.altitudeM - q.altitudeM);
    movingS += p.t - q.t;
  });
  const seconds = (place.endUs - place.startUs) / S,
    lost = place.gaps.reduce((s, g) => s + (g.endUs - g.startUs) / S, 0),
    { actions, features } = findActions(points, motion),
    seen = 1 - lost / seconds,
    felt = Math.min(1, motion.length / (seconds * 5));
  return {
    kind: "run",
    number,
    ...place,
    distanceM,
    dropM,
    durationS: seconds,
    movingS,
    averageMps: movingS ? distanceM / movingS : 0,
    topMps: quantile(
      average(
        points.map((p) => p.speedMps),
        1,
      ),
      0.98,
    ),
    actions,
    possibleFalls: findFalls(points, motion),
    features,
    score: {
      value: scorer.score(features),
      scorer: scorer.id,
      demo: scorer.demo,
    },
    confidence: Math.round(100 * seen * (0.4 + 0.6 * felt)) / 100,
  };
}

function findActions(
  points: readonly Point[],
  motion: readonly MotionWindow[],
): { actions: ActionSegment[]; features: ScoreFeatures } {
  const actions: ActionSegment[] = [],
    slow = points.filter((p) => !p.moving);
  const add = (
    action: ActionSegment["action"],
    a: number,
    b: number,
    count = 1,
  ) => actions.push({ action, ...span(a, b), count });
  // Stops
  for (let i = 0; i < slow.length;) {
    let j = i;
    while (j + 1 < slow.length && slow[j + 1]!.t - slow[j]!.t < 3) j++;
    if (slow[j]!.t - slow[i]!.t >= 5) add("stationary", slow[i]!.t, slow[j]!.t);
    i = j + 1;
  }
  const still = [...actions],
    stopped = (t: number) =>
      still.some((s) => t * S >= s.startUs && t * S <= s.endUs);
  // Almost weightless for 0.4 s or more
  for (let i = 0; i < motion.length;) {
    let j = i;
    while (j < motion.length && motion[j]!.meanMps2 < 4) j++;
    if (j - i >= 2)
      add(
        "air",
        motion[i]!.timestampUs / S - 0.1,
        motion[j - 1]!.timestampUs / S + 0.1,
      );
    i = Math.max(j, i + 1);
  }
  // Turns: the side changes when the smoothed turning rate changes sign.
  const rate = average(
      motion.map((w) => w.yawRadps),
      2,
    ),
    turns: { a: number; b: number; angle: number }[] = [];
  for (let i = 0; i < rate.length;) {
    let j = i,
      angle = 0;
    while (
      j < rate.length &&
      Math.sign(rate[j]!) === Math.sign(rate[i]!) &&
      (j === i || motion[j]!.timestampUs - motion[j - 1]!.timestampUs < 0.5 * S)
    )
      angle += rate[j++]! * 0.2;
    j = Math.max(j, i + 1);
    const a = motion[i]!.timestampUs / S,
      b = motion[j - 1]!.timestampUs / S;
    if (Math.abs(angle) > 0.35 && b - a >= 0.6 && b - a < 8 && !stopped(a))
      turns.push({ a, b, angle });
    i = j;
  }
  const linked: (typeof turns)[] = [];
  for (const turn of turns) {
    const last = linked.at(-1)?.at(-1);
    if (
      last &&
      turn.a - last.b < 1.5 &&
      Math.sign(turn.angle) !== Math.sign(last.angle)
    )
      linked.at(-1)!.push(turn);
    else linked.push([turn]);
  }
  const chains = linked.filter((l) => l.length >= 3);
  for (const l of chains) add("linked_turns", l[0]!.a, l.at(-1)!.b, l.length);
  // What is left while sliding
  const busy = [...actions].sort((a, b) => a.startUs - b.startUs);
  let from = points[0]?.t ?? 0;
  for (const s of [...busy, null]) {
    const to = s ? s.startUs / S : (points.at(-1)?.t ?? 0);
    if (motion.length && to - from >= 4) add("straight_glide", from, to);
    if (s) from = Math.max(from, s.endUs / S);
  }
  const inTurns = chains.flat(),
    lengths = inTurns.map((t) => t.b - t.a),
    average_ = mean(lengths),
    spread = Math.sqrt(mean(lengths.map((l) => (l - average_) ** 2))),
    side = (sign: number) =>
      mean(
        inTurns
          .filter((t) => Math.sign(t.angle) === sign)
          .map((t) => t.b - t.a),
      ),
    left = side(1),
    right = side(-1),
    turning = chains.reduce((s, l) => s + l.at(-1)!.b - l[0]!.a, 0),
    resting = still.reduce((s, a) => s + (a.endUs - a.startUs) / S, 0),
    total = (points.at(-1)?.t ?? 0) - (points[0]?.t ?? 0) - resting;
  return {
    actions: actions.sort((a, b) => a.startUs - b.startUs),
    features: {
      turns: inTurns.length,
      rhythm: average_ ? Math.max(0, 1 - spread / average_) : 0,
      balance: Math.min(left, right) / (Math.max(left, right) || 1),
      flow: total > 0 ? Math.min(1, turning / total) : 0,
    },
  };
}

/** A hard hit, tumbling, then no movement. A jump or a hard stop lacks one of them. */
function findFalls(
  points: readonly Point[],
  motion: readonly MotionWindow[],
): PossibleFall[] {
  const falls: PossibleFall[] = [];
  motion.forEach((hit) => {
    const t = hit.timestampUs / S;
    if (hit.peakMps2 < 28 || t - (falls.at(-1)?.timestampUs ?? -1e12) / S < 20)
      return;
    const around = between(motion, t - 1, t + 3),
      tumble = Math.max(...around.map((w) => w.spinRadps)),
      after = between(motion, t + 4, t + 9),
      rest = after.length
        ? after.filter((w) => w.shakeMps2 < 0.8).length / after.length
        : 0;
    if (tumble < 3 || rest < 0.7) return;
    const before = points.filter((p) => p.t > t - 6 && p.t < t - 1),
      later = points.filter((p) => p.t > t + 4 && p.t < t + 9),
      place = points.find((p) => Math.abs(p.t - t) <= 1);
    const speed = before.length > 2 && later.length > 2,
      // Ground covered, not the speed of each fix: that one jitters.
      pace = (part: Point[]) =>
        Math.hypot(part.at(-1)!.x - part[0]!.x, part.at(-1)!.y - part[0]!.y) /
        (part.at(-1)!.t - part[0]!.t);
    // A phone dropped while standing also hits, tumbles and lies still.
    if (speed && (pace(before) < 2.5 || pace(later) > 2)) return;
    falls.push({
      timestampUs: hit.timestampUs,
      confidence:
        Math.round(
          100 *
            Math.min(
              0.9,
              (speed ? 0.45 : 0.2) +
                0.15 * Math.min(1, (hit.peakMps2 - 28) / 30) +
                0.15 * Math.min(1, (tumble - 3) / 5) +
                0.15 * rest,
            ),
        ) / 100,
      lat: place?.lat ?? null,
      lon: place?.lon ?? null,
    });
  });
  return falls;
}
