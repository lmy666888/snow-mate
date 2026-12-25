import type { Land } from "./land";
import { nearLines, type XZ } from "./lines";
import { hash } from "./noise";
/** Triangles for drawing a Land, small along one run and wide far away. */
export interface LandMesh {
  xyz: Float32Array;
  index: Uint32Array;
  /** Distance of every corner to the nearest track of the day. */
  trackM: Float32Array;
  /** Height above the sea at y = 0 of the mesh. */
  baseM: number;
  /** Height of the drawn surface. Exact near every track. */
  surface(x: number, z: number): number;
}
/** Halvings of the square's side. */
const DEPTH = 13,
  N = 1 << DEPTH,
  /** Corners this near to a track stay on the grid, so that the drawn surface
   * can be looked up exactly. */
  STRAIGHT_M = 45;
/**
 * A square cut in half again and again along the longest side. Where one
 * triangle is cut its neighbour is cut at the same point, so there are no cracks
 * between fine and coarse parts.
 */
export function meshOf(
  land: Land,
  along: readonly (readonly XZ[])[],
  options: { fineM?: number; coarse?: number; halfM?: number } = {},
): LandMesh {
  const { fineM = 2.4, coarse = 0.12, halfM = 9800 } = options,
    points = along.flat(),
    xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1]),
    least = (v: number[]) => v.reduce((a, b) => Math.min(a, b)),
    most = (v: number[]) => v.reduce((a, b) => Math.max(a, b)),
    cx = (least(xs) + most(xs)) / 2,
    cz = (least(zs) + most(zs)) / 2,
    half = Math.max(
      halfM,
      (most(xs) - least(xs)) / 2 + 3000,
      (most(zs) - least(zs)) / 2 + 3000,
    ),
    cell = (2 * half) / N,
    x0 = cx - half,
    z0 = cz - half,
    toRun = nearLines(along),
    key = (u: number, v: number) => v * (N + 1) + u,
    cut = new Set<number>(),
    known = new Map<number, number>();
  /** Both triangles of a side ask for its middle. */
  function toRunAt(u: number, v: number) {
    const k = key(u, v);
    let d = known.get(k);
    if (d === undefined)
      known.set(k, (d = toRun(x0 + u * cell, z0 + v * cell).d));
    return d;
  }
  /** Cutting here needs the cuts that made the two triangles of this side. */
  function activate(u: number, v: number) {
    if (u < 0 || v < 0 || u > N || v > N) return;
    const k = key(u, v);
    if (cut.has(k)) return;
    cut.add(k);
    const bits = u | v,
      s = bits & -bits;
    if (s >= N) return;
    if (u & s && v & s) {
      // The middle of a square, on the line from the middle of the next larger
      // square to its corner. The other two corners were cut before.
      if (s === N / 2) return;
      const mu = (u - s) & (2 * s) ? u - s : u + s,
        mv = (v - s) & (2 * s) ? v - s : v + s;
      activate(mu, 2 * v - mv);
      activate(2 * u - mu, mv);
    } else if (u & s) {
      activate(u, v - s);
      activate(u, v + s);
    } else {
      activate(u - s, v);
      activate(u + s, v);
    }
  }
  /** Sides of the smallest triangles have no middle on the grid. Its key would
   * be that of a corner far away. */
  const whole = (au: number, av: number, bu: number, bv: number) =>
    !((au + bu) & 1 || (av + bv) & 1);
  /** a and b are the ends of the longest side, c lies opposite. */
  type Visit = (
    au: number,
    av: number,
    bu: number,
    bv: number,
    cu: number,
    cv: number,
  ) => void;
  const refine: Visit = (au, av, bu, bv, cu, cv) => {
    const long = Math.hypot(au - bu, av - bv) * cell;
    if (long < fineM * 1.01 || !whole(au, av, bu, bv)) return;
    const mu = (au + bu) / 2,
      mv = (av + bv) / 2,
      d = toRunAt(mu, mv) - long / 2;
    if (
      long > Math.min(700, Math.max(fineM * 1.42, coarse * 1.42 * (d - 10)))
    ) {
      activate(mu, mv);
      refine(cu, cv, au, av, mu, mv);
      refine(bu, bv, cu, cv, mu, mv);
    }
  };
  // The two halves of the square
  refine(0, 0, N, N, N, 0);
  refine(N, N, 0, 0, 0, N);
  const ids = new Map<number, number>(),
    corners: [number, number][] = [],
    index: number[] = [],
    id = (u: number, v: number) => {
      const k = key(u, v);
      let n = ids.get(k);
      if (n === undefined) {
        ids.set(k, (n = corners.length));
        corners.push([u, v]);
      }
      return n;
    };
  const split = (au: number, av: number, bu: number, bv: number) =>
    whole(au, av, bu, bv) && cut.has(key((au + bu) / 2, (av + bv) / 2));
  const emit: Visit = (au, av, bu, bv, cu, cv) => {
    if (split(au, av, bu, bv)) {
      const mu = (au + bu) / 2,
        mv = (av + bv) / 2;
      emit(cu, cv, au, av, mu, mv);
      emit(bu, bv, cu, cv, mu, mv);
    } else index.push(id(au, av), id(bu, bv), id(cu, cv));
  };
  emit(0, 0, N, N, N, 0);
  emit(N, N, 0, 0, 0, N);
  // Legs of the smallest triangle at each corner, to move it a little
  const xyz = new Float32Array(corners.length * 3),
    trackM = new Float32Array(corners.length),
    room = new Float32Array(corners.length).fill(Infinity),
    baseM = Math.round((land.range[0] + land.range[1]) / 2);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!],
      leg =
        (Math.hypot(
          corners[a]![0] - corners[b]![0],
          corners[a]![1] - corners[b]![1],
        ) *
          cell) /
        1.4142;
    for (const k of [a, b, c]) room[k] = Math.min(room[k]!, leg);
  }
  corners.forEach(([u, v], k) => {
    let x = x0 + u * cell,
      z = z0 + v * cell;
    const near = land.toTrack(x, z).d,
      // Never on the rim, and never so far that a triangle turns over
      loose =
        near > STRAIGHT_M && u && v && u < N && v < N ? 0.42 * room[k]! : 0;
    x += (hash(u, v, land.seed) - 0.5) * loose;
    z += (hash(u, v, land.seed + 9) - 0.5) * loose;
    xyz.set([x, land.height(x, z, near) - baseM, z], k * 3);
    trackM[k] = near;
  });
  function surface(x: number, z: number) {
    const u = Math.min(N - 1e-6, Math.max(0, (x - x0) / cell)),
      v = Math.min(N - 1e-6, Math.max(0, (z - z0) / cell));
    let [au, av, bu, bv, cu, cv] =
      u > v ? [0, 0, N, N, N, 0] : [N, N, 0, 0, 0, N];
    while (split(au!, av!, bu!, bv!)) {
      const mu: number = (au! + bu!) / 2,
        mv: number = (av! + bv!) / 2,
        // On which side of the cut
        side = (cu! - mu) * (v - mv) - (cv! - mv) * (u - mu),
        first = (cu! - mu) * (av! - mv) - (cv! - mv) * (au! - mu);
      [au, av, bu, bv, cu, cv] =
        side * first >= 0 ? [cu, cv, au, av, mu, mv] : [bu, bv, cu, cv, mu, mv];
    }
    const [a, b, c] = [
        ids.get(key(au!, av!))! * 3,
        ids.get(key(bu!, bv!))! * 3,
        ids.get(key(cu!, cv!))! * 3,
      ],
      ux = xyz[b]! - xyz[a]!,
      uz = xyz[b + 2]! - xyz[a + 2]!,
      vx = xyz[c]! - xyz[a]!,
      vz = xyz[c + 2]! - xyz[a + 2]!,
      area = ux * vz - uz * vx || 1,
      dx = x - xyz[a]!,
      dz = z - xyz[a + 2]!,
      p = (dx * vz - dz * vx) / area,
      q = (ux * dz - uz * dx) / area;
    return (
      xyz[a + 1]! +
      (xyz[b + 1]! - xyz[a + 1]!) * p +
      (xyz[c + 1]! - xyz[a + 1]!) * q
    );
  }
  return { xyz, index: new Uint32Array(index), trackM, baseM, surface };
}
