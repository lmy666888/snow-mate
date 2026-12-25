/** The ride as a pure function of time: place, direction, lean and camera.
 * A replay knows what comes next, so everything is smoothed to both sides.
 * That keeps the camera from shaking and from trailing behind. */
import type { ClipData } from "./types";
const HZ = 60,
  G = 9.80665;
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
export function smoothed(values: Float64Array, seconds: number) {
  const reach = Math.ceil(seconds * HZ * 3),
    weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
      Math.exp(-0.5 * ((i - reach) / (seconds * HZ)) ** 2),
    );
  return values.map((_, i) => {
    let sum = 0,
      all = 0;
    for (let k = -reach; k <= reach; k++) {
      const v = values[i + k];
      if (v === undefined) continue;
      sum += v * weights[k + reach]!;
      all += weights[k + reach]!;
    }
    return sum / all;
  });
}
export function buildRide(clip: ClipData, before = 14, after = 14) {
  const from = -before,
    count = Math.round((clip.seconds + before + after) * HZ) + 1,
    raw = [0, 1].map((k) => {
      let i = 0;
      return Float64Array.from({ length: count }, (_, n) => {
        const t = from + n / HZ,
          list = clip.track;
        while (i < list.length - 2 && list[i + 1]![3] <= t) i++;
        const a = list[i]!,
          b = list[i + 1]!,
          f = Math.min(1, Math.max(0, (t - a[3]) / (b[3] - a[3])));
        return a[k]! + (b[k]! - a[k]!) * f;
      });
    }),
    [x, z] = raw.map((v) => smoothed(v, 0.5)) as [Float64Array, Float64Array],
    slope = (v: Float64Array) =>
      v.map(
        (_, i) =>
          ((v[Math.min(count - 1, i + 1)]! - v[Math.max(0, i - 1)]!) * HZ) / 2,
      ),
    vx = slope(x),
    vz = slope(z),
    ax = slope(vx),
    az = slope(vz),
    speed = vx.map((v, i) => Math.hypot(v, vz[i]!)),
    side = smoothed(
      // Left of (x, z) is (z, -x).
      ax.map((a, i) => (a * vz[i]! - az[i]! * vx[i]!) / Math.max(1, speed[i]!)),
      0.15,
    ),
    sway = smoothed(side, 0.5),
    cx = smoothed(vx, 1.3),
    cz = smoothed(vz, 1.3);
  const way = new Float64Array(count);
  for (let i = 1; i < count; i++) way[i] = way[i - 1]! + speed[i]! / HZ;
  const pick = (v: Float64Array, t: number) => {
    const n = Math.min(count - 1.001, Math.max(0, (t - from) * HZ)),
      i = Math.floor(n);
    return v[i]! + (v[i + 1]! - v[i]!) * (n - i);
  };
  /** A jump follows from how long it lasted: up and down under gravity. */
  const lift = (t: number) => {
    const jump = clip.air.find(([a, b]) => t > a && t < b);
    return jump ? (G / 2) * (t - jump[0]) * (jump[1] - t) : 0;
  };
  return {
    from,
    to: clip.seconds + after,
    lift,
    way: (t: number) => pick(way, t),
    at(t: number): Moment {
      const a = pick(vx, t),
        b = pick(vz, t),
        size = Math.hypot(a, b) || 1,
        c = pick(cx, t),
        d = pick(cz, t),
        far = Math.hypot(c, d) || 1;
      return {
        x: pick(x, t),
        z: pick(z, t),
        lift: lift(t),
        dx: a / size,
        dz: b / size,
        cx: c / far,
        cz: d / far,
        speed: size,
        side: pick(side, t),
        sway: pick(sway, t),
      };
    },
  };
}
export type Ride = ReturnType<typeof buildRide>;
/** A value along the clip, prepared once and smoothed to both sides. */
export function along(
  ride: Ride,
  value: (t: number) => number,
  seconds: number,
) {
  const list = smoothed(
    Float64Array.from(
      { length: Math.ceil((ride.to - ride.from) * HZ) },
      (_, i) => value(ride.from + i / HZ),
    ),
    seconds,
  );
  return (t: number) => {
    const n = Math.min(list.length - 1.001, Math.max(0, (t - ride.from) * HZ)),
      i = Math.floor(n);
    return list[i]! + (list[i + 1]! - list[i]!) * (n - i);
  };
}
