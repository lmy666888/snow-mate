/** Finds things near a place without looking at all of them. */
export function cells<T>(sizeM: number) {
  const map = new Map<number, T[]>(),
    at = (i: number, j: number) => (i + 32_768) * 65_536 + j + 32_768;
  return {
    add(x: number, z: number, item: T) {
      const key = at(Math.floor(x / sizeM), Math.floor(z / sizeM)),
        list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    },
    /** Everything within `reach` cells, and a little more. */
    near(x: number, z: number, reach: number, visit: (item: T) => void) {
      const i = Math.floor(x / sizeM),
        j = Math.floor(z / sizeM);
      for (let a = i - reach; a <= i + reach; a++)
        for (let b = j - reach; b <= j + reach; b++) {
          const list = map.get(at(a, b));
          if (list) for (const item of list) visit(item);
        }
    },
  };
}
export type XZ = readonly [x: number, z: number, ...rest: number[]];
type Segment = [ax: number, az: number, bx: number, bz: number];
const CELL = 40,
  REACH = 3;
/** Up to here a distance is exact. Farther away it is only close to the truth. */
export const EXACT_M = CELL * REACH;
export interface Near {
  /** Metres to the line. */
  d: number;
  /** Signed metres across the nearest segment, positive to its left. */
  across: number;
}
/** Distance to lines. Pieces are separate: nothing lies between two of them. */
export function nearLines(lines: readonly (readonly XZ[])[]) {
  const map = cells<Segment>(CELL),
    coarse: [number, number][] = [];
  for (const line of lines) {
    let last: XZ | null = null;
    line.forEach((b, i) => {
      const a = line[Math.max(0, i - 1)]!;
      if (line.length > 1 && !i) return;
      const s: Segment = [a[0], a[1], b[0], b[1]],
        parts = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL) || 1;
      // Long segments are listed along their whole way.
      for (let k = 0; k <= parts; k++)
        map.add(
          a[0] + ((b[0] - a[0]) * k) / parts,
          a[1] + ((b[1] - a[1]) * k) / parts,
          s,
        );
    });
    for (const p of line)
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 30) {
        coarse.push([p[0], p[1]]);
        last = p;
      }
  }
  return (x: number, z: number): Near => {
    let far = Infinity;
    for (const [a, b] of coarse)
      far = Math.min(far, (a - x) ** 2 + (b - z) ** 2);
    far = Math.sqrt(far);
    if (far > EXACT_M + 60) return { d: far, across: far };
    let best = Infinity,
      across = far;
    const look = ([ax, az, bx, bz]: Segment) => {
      const ux = bx - ax,
        uz = bz - az,
        size = ux * ux + uz * uz || 1,
        t = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / size)),
        d = (ax + ux * t - x) ** 2 + (az + uz * t - z) ** 2;
      if (d < best) {
        best = d;
        across = ((x - ax) * uz - (z - az) * ux) / Math.sqrt(size);
      }
    };
    // One cell around is enough for everything closer than a cell.
    map.near(x, z, 1, look);
    if (best > CELL * CELL) map.near(x, z, REACH, look);
    return { d: Math.min(far, Math.sqrt(best)), across };
  };
}
