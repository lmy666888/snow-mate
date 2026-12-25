/** The ride as a pure function of time: place, direction, lean and camera.
 * A replay knows what comes next, so everything is smoothed to both sides.
 * That keeps the camera from shaking and from trailing behind. */
import type { LandPoint } from "@snowmate/ride-track";
const HZ = 30,
  G = 9.80665,
  /** Slower than this the direction of travel is only noise. */
  STILL_MPS = 0.9,
  /** Nobody flies longer. Such a reading is an error and lifts nobody up. */
  AIR_MAX_S = 2.5;
export interface Moment {
  x: number;
  z: number;
  /** Height above the snow, from the measured time in the air. */
  lift: number;
  /** Direction of travel. */
  dx: number;
  dz: number;
  /** Calmer direction for the camera. */
  cx: number;
  cz: number;
  speed: number;
  /** Sideways acceleration in m/s². Positive in a left turn. */
  side: number;
  /** The same, calmer, for the camera. */
  sway: number;
}
/** Smooth to both sides, however wide: three plain averages in a row. */
export function smoothed(values: Float64Array, seconds: number) {
  const half = Math.max(1, Math.round(seconds * HZ * 0.94)),
    n = values.length;
  let from = values;
  for (let round = 0; round < 3; round++) {
    const sums = new Float64Array(n + 1),
      to = new Float64Array(n);
    for (let i = 0; i < n; i++) sums[i + 1] = sums[i]! + from[i]!;
    for (let i = 0; i < n; i++) {
      // The window shrinks evenly at the ends, so that they stay in place.
      const reach = Math.min(half, i, n - 1 - i);
      to[i] = (sums[i + reach + 1]! - sums[i - reach]!) / (2 * reach + 1);
    }
    from = to;
  }
  return from;
}
/** A direction for every moment. While someone stands, it turns evenly from the
 * last one to the next. */
function directions(vx: Float64Array, vz: Float64Array) {
  const n = vx.length,
    dx = new Float64Array(n),
    dz = new Float64Array(n);
  let last = -1;
  for (let i = 0; i < n; i++) {
    const v = Math.hypot(vx[i]!, vz[i]!);
    if (v < STILL_MPS) continue;
    dx[i] = vx[i]! / v;
    dz[i] = vz[i]! / v;
    const from = last < 0 ? i : last,
      a = Math.atan2(dz[from]!, dx[from]!),
      b = Math.atan2(dz[i]!, dx[i]!),
      turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    for (let k = last + 1; k < i; k++) {
      const angle = last < 0 ? b : a + (turn * (k - last)) / (i - last);
      dx[k] = Math.cos(angle);
      dz[k] = Math.sin(angle);
    }
    last = i;
  }
  for (let k = last + 1; k < n; k++) {
    dx[k] = last < 0 ? 0 : dx[last]!;
    dz[k] = last < 0 ? 1 : dz[last]!;
  }
  return [dx, dz] as const;
}
/** One piece of a run without a gap. */
function buildPiece(
  points: readonly LandPoint[],
  air: readonly (readonly [number, number])[],
) {
  // While someone stands only the signal wanders: straight from start to end of the stand.
  const list = points.filter(
      (p, i) =>
        p.moving ||
        !i ||
        i === points.length - 1 ||
        points[i - 1]!.moving ||
        points[i + 1]!.moving,
    ),
    from = points[0]!.s,
    to = points.at(-1)!.s,
    count = Math.max(2, Math.ceil((to - from) * HZ) + 1);
  const raw = (["x", "z"] as const).map((key) => {
      let i = 0;
      return Float64Array.from({ length: count }, (_, n) => {
        const t = Math.min(to, from + n / HZ);
        while (i < list.length - 2 && list[i + 1]!.s <= t) i++;
        const a = list[i]!,
          b = list[i + 1]!,
          f = Math.min(1, Math.max(0, (t - a.s) / (b.s - a.s || 1)));
        return a[key] + (b[key] - a[key]) * f;
      });
    }),
    [x, z] = raw.map((v) => smoothed(v, 0.5)) as [Float64Array, Float64Array],
    slope = (v: Float64Array) =>
      v.map((_, i) => {
        const a = Math.max(0, i - 1),
          b = Math.min(count - 1, i + 1);
        return ((v[b]! - v[a]!) * HZ) / (b - a);
      }),
    vx = slope(x),
    vz = slope(z),
    ax = slope(vx),
    az = slope(vz),
    speed = vx.map((v, i) => Math.hypot(v, vz[i]!)),
    [hx, hz] = directions(vx, vz),
    dx = smoothed(hx, 0.12),
    dz = smoothed(hz, 0.12),
    side = smoothed(
      // Left of (x, z) is (z, -x).
      ax.map((a, i) =>
        speed[i]! < STILL_MPS ? 0 : a * hz[i]! - az[i]! * hx[i]!,
      ),
      0.15,
    ),
    sway = smoothed(side, 0.5),
    cx = smoothed(hx, 1.3),
    cz = smoothed(hz, 1.3),
    way = new Float64Array(count);
  for (let i = 1; i < count; i++) way[i] = way[i - 1]! + speed[i]! / HZ;
  const pick = (v: Float64Array, t: number) => {
    const n = Math.min(count - 1.001, Math.max(0, (t - from) * HZ)),
      i = Math.floor(n);
    return v[i]! + (v[i + 1]! - v[i]!) * (n - i);
  };
  const jumps = air.filter(
    ([a, b]) => a >= from && b <= to && b > a && b - a <= AIR_MAX_S,
  );
  /** A jump follows from how long it lasted: up and down under gravity. */
  const lift = (t: number) => {
    const jump = jumps.find(([a, b]) => t > a && t < b);
    return jump ? (G / 2) * (t - jump[0]) * (jump[1] - t) : 0;
  };
  /** A value along the way, prepared once and smoothed to both sides. */
  const along = (value: (t: number) => number, seconds: number) => {
    const list = smoothed(
      Float64Array.from({ length: count }, (_, i) => value(from + i / HZ)),
      seconds,
    );
    return (t: number) => pick(list, t);
  };
  return {
    from,
    to,
    jumps,
    lift,
    along,
    way: (t: number) => pick(way, t),
    at(t: number): Moment {
      const unit = (a: number, b: number) => {
          const size = Math.hypot(a, b) || 1;
          return [a / size, b / size] as const;
        },
        [ux, uz] = unit(pick(dx, t), pick(dz, t)),
        [fx, fz] = unit(pick(cx, t), pick(cz, t));
      return {
        x: pick(x, t),
        z: pick(z, t),
        lift: lift(t),
        dx: ux,
        dz: uz,
        cx: fx,
        cz: fz,
        speed: pick(speed, t),
        side: pick(side, t),
        sway: pick(sway, t),
      };
    },
  };
}
export type Piece = ReturnType<typeof buildPiece>;
/** Pieces are separate rides. Nobody knows what happened between two of them. */
export function buildRide(
  pieces: readonly (readonly LandPoint[])[],
  air: readonly (readonly [number, number])[],
) {
  const list = pieces
    .filter((p) => p.length > 1 && p.at(-1)!.s > p[0]!.s)
    .map((p) => buildPiece(p, air));
  if (!list.length) throw new Error("a ride needs a way");
  const from = list[0]!.from,
    to = list.at(-1)!.to,
    clamp = (t: number) => Math.min(to, Math.max(from, t));
  return {
    pieces: list,
    from,
    to,
    /** Null while the signal is lost. */
    pieceAt: (t: number): Piece | null =>
      list.find((p) => clamp(t) >= p.from && clamp(t) <= p.to) ?? null,
    /** Where the signal is lost at a time: when that begins and ends. */
    gapAt(t: number): [number, number] | null {
      for (let i = 1; i < list.length; i++)
        if (t > list[i - 1]!.to && t < list[i]!.from)
          return [list[i - 1]!.to, list[i]!.from];
      return null;
    },
  };
}
export type Ride = ReturnType<typeof buildRide>;
