/** The sample's snow surface: the demo mountain, bent so that the track lies on it,
 * with invented detail away from the track. The same seed gives the same land. */
import type { ClipData } from "./types";
export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (i: number, j: number, seed: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth random hills between -1 and 1. */
export function noise(x: number, y: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    f = x - i,
    g = y - j,
    u = f * f * (3 - 2 * f),
    v = g * g * (3 - 2 * g),
    a = hash(i, j, seed),
    b = hash(i + 1, j, seed),
    c = hash(i, j + 1, seed),
    d = hash(i + 1, j + 1, seed);
  return 2 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) - 1;
}
export const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Distance to a line of points. */
export function distanceTo(lines: readonly (readonly [number, number])[][]) {
  return (x: number, z: number) => {
    let best = Infinity;
    for (const line of lines)
      for (let i = 1; i < line.length; i++) {
        const [ax, az] = line[i - 1]!,
          [bx, bz] = line[i]!,
          ux = bx - ax,
          uz = bz - az,
          t = Math.min(
            1,
            Math.max(
              0,
              ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1),
            ),
          );
        best = Math.min(best, (ax + ux * t - x) ** 2 + (az + uz * t - z) ** 2);
      }
    return Math.sqrt(best);
  };
}
/** Half as wide as the smooth piste around the track. */
export const PISTE_M = 11;
const SPOKES = 210,
  /** Metres at which the rings begin to widen. */
  INNER = 40,
  REACH_M = 9500,
  TURN = 2 * Math.PI;
export function buildGround(clip: ClipData, seed = 7) {
  const { west, south, cellM, size, heights } = clip.hills,
    clamp = (i: number) => Math.min(size - 1, Math.max(0, i)),
    cell = (c: number, r: number) =>
      heights[clamp(r) * size + clamp(c)]! - clip.baseM,
    curve = (a: number, b: number, c: number, d: number, f: number) =>
      b +
      0.5 *
        f *
        (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  const hills = (x: number, z: number) => {
    const u = clamp((x - west) / cellM),
      v = clamp((south - z) / cellM),
      i = Math.floor(u),
      j = Math.floor(v),
      row = (n: number) =>
        curve(
          cell(i - 1, n),
          cell(i, n),
          cell(i + 1, n),
          cell(i + 2, n),
          u - i,
        );
    return curve(row(j - 1), row(j), row(j + 1), row(j + 2), v - j);
  };
  const line = clip.track.map(([x, z]) => [x, z] as [number, number]),
    toTrack = distanceTo([line]),
    // Averaged over some seconds: the piste has no steps from sensor noise.
    known = clip.track.map(([x, z], i) => {
      let sum = 0,
        all = 0;
      for (let k = -4; k <= 4; k++) {
        const p = clip.track[i + k];
        if (!p) continue;
        const w = Math.exp(-((k / 2.5) ** 2));
        sum += (p[2] - hills(p[0], p[1])) * w;
        all += w;
      }
      return [x, z, sum / all] as const;
    });
  function height(x: number, z: number) {
    let sum = 0,
      all = 0;
    for (const [a, b, c] of known) {
      const w = 1 / ((a - x) ** 2 + (b - z) ** 2 + 36) ** 2;
      sum += w * c;
      all += w;
    }
    const d = toTrack(x, z),
      wild = step(PISTE_M, 70, d),
      r = Math.hypot(x, z),
      far = step(900, 4200, r);
    const ridge = 1 - Math.abs(noise(x / 1500, z / 1500, seed + 3)),
      crest = 1 - Math.abs(noise(x / 520, z / 520, seed + 4));
    return (
      hills(x, z) +
      (sum / all) * (1 - step(120, 700, d)) +
      // A low bank along the piste
      0.9 * step(PISTE_M - 2, PISTE_M + 5, d) +
      wild *
        (6 * noise(x / 95, z / 95, seed) +
          // Small shapes end where the net is too wide for them.
          2.2 * noise(x / 31, z / 31, seed + 1) * (1 - step(250, 700, r)) +
          0.7 * noise(x / 11, z / 11, seed + 2) * (1 - step(60, 220, r))) +
      far * (1150 * ridge ** 2.4 + 330 * crest ** 2 - 420)
    );
  }
  // Rings around the middle, wider with the distance: every mesh is about as long
  // as it is wide, and there are no seams between near and far.
  const radius = (ring: number) =>
      INNER * (Math.exp((ring * TURN) / SPOKES) - 1),
    rings = Math.ceil((Math.log(REACH_M / INNER + 1) * SPOKES) / TURN),
    count = 1 + rings * SPOKES,
    xyz = new Float32Array(count * 3),
    trackM = new Float32Array(count),
    jitter = random(seed),
    at = (ring: number, spoke: number) =>
      ring
        ? 1 + (ring - 1) * SPOKES + (((spoke % SPOKES) + SPOKES) % SPOKES)
        : 0;
  const put = (k: number, x: number, z: number) => {
    xyz.set([x, height(x, z), z], k * 3);
    trackM[k] = toTrack(x, z);
  };
  put(0, 0, 0);
  for (let i = 1; i <= rings; i++)
    for (let j = 0; j < SPOKES; j++) {
      const r = radius(i),
        a = (j * TURN) / SPOKES,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r,
        // Straight near the track, so that heights can be looked up exactly.
        loose = toTrack(x, z) > 45 && i < rings ? (0.6 * r * TURN) / SPOKES : 0;
      put(at(i, j), x + (jitter() - 0.5) * loose, z + (jitter() - 0.5) * loose);
    }
  /** The two triangles between two rings and two spokes. */
  const corners = (i: number, j: number) => {
    const a = at(i, j),
      b = at(i + 1, j),
      c = at(i, j + 1),
      d = at(i + 1, j + 1);
    return (i + j) % 2 ? [a, c, b, b, c, d] : [a, d, b, a, c, d];
  };
  const list: number[] = [];
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < SPOKES; j++) {
      const t = corners(i, j);
      for (const k of [0, 3])
        if (new Set(t.slice(k, k + 3)).size === 3)
          list.push(...t.slice(k, k + 3));
    }
  const index = new Uint32Array(list);
  /** Height of the drawn triangles. Exact within 40 m of the track. */
  function surface(x: number, z: number) {
    const angle = ((Math.atan2(z, x) % TURN) + TURN) % TURN,
      half = TURN / SPOKES / 2,
      j = Math.floor(angle / (2 * half)),
      // Between two spokes a ring is a straight line, a little further in.
      r =
        (Math.hypot(x, z) * Math.cos(angle - (2 * j + 1) * half)) /
        Math.cos(half),
      i = Math.min(
        rings - 1,
        Math.floor((Math.log(r / INNER + 1) * SPOKES) / TURN),
      ),
      t = corners(i, j);
    let best = -Infinity,
      y = 0;
    for (const k of [0, 3]) {
      const p = t[k]! * 3,
        q = t[k + 1]! * 3,
        s = t[k + 2]! * 3,
        ux = xyz[q]! - xyz[p]!,
        uz = xyz[q + 2]! - xyz[p + 2]!,
        vx = xyz[s]! - xyz[p]!,
        vz = xyz[s + 2]! - xyz[p + 2]!,
        area = ux * vz - uz * vx;
      if (Math.abs(area) < 1e-9) continue;
      const dx = x - xyz[p]!,
        dz = z - xyz[p + 2]!,
        u = (dx * vz - dz * vx) / area,
        v = (ux * dz - uz * dx) / area,
        inside = Math.min(u, v, 1 - u - v);
      if (inside > best) {
        best = inside;
        y =
          xyz[p + 1]! +
          (xyz[q + 1]! - xyz[p + 1]!) * u +
          (xyz[s + 1]! - xyz[p + 1]!) * v;
      }
    }
    return y;
  }
  return { height, surface, toTrack, xyz, trackM, index };
}
export type Ground = ReturnType<typeof buildGround>;
export interface Tree {
  x: number;
  y: number;
  z: number;
  size: number;
  turn: number;
  near: boolean;
}
/** No tree stands within this distance of any track of the day. */
export const CLEAR_M = 14;
export function plantTrees(clip: ClipData, ground: Ground, seed = 11): Tree[] {
  const next = random(seed),
    line = clip.track.map(([x, z]) => [x, z] as [number, number]),
    close = clip.others
      .map((l) => l.filter(([x, z]) => Math.hypot(x, z) < 1100))
      .filter((l) => l.length > 1),
    toAny = distanceTo([line, ...close]),
    taken = new Set<string>(),
    trees: Tree[] = [];
  for (let k = 0; k < 14_000; k++) {
    // More of them close by, where they can be told apart
    const r = 950 * next() ** 1.15,
      a = next() * 2 * Math.PI,
      x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      wood =
        noise(x / 120, z / 120, seed + 1) + 0.45 * noise(x / 38, z / 38, seed),
      chance = next(),
      size = 0.7 + 0.75 * next(),
      turn = next() * 6.28,
      slot = `${Math.round(x / 4.5)},${Math.round(z / 4.5)}`;
    const d = toAny(x, z),
      // Woods come closest where a piste was cut through them.
      edge = 0.55 * (1 - step(20, 75, d));
    if (d < CLEAR_M || taken.has(slot)) continue;
    if (chance > step(-0.45, 0.65, wood + edge)) continue;
    taken.add(slot);
    trees.push({
      x,
      z,
      y: ground.height(x, z) - 0.3,
      // Young trees at the edge of the wood
      size: size * (0.55 + 0.45 * step(CLEAR_M, 34, d)),
      turn,
      near: r < 260,
    });
  }
  return trees;
}
