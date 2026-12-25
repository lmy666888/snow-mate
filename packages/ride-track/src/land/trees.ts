import type { Land } from "./land";
import type { XZ } from "./lines";
import { nearLines } from "./lines";
import { hash, noise, step } from "./noise";
export interface Tree {
  x: number;
  /** Foot of the tree, a little below the snow. */
  y: number;
  z: number;
  size: number;
  turn: number;
  /** A fixed number from 0 to 1. Fewer trees means leaving out high ones. */
  rank: number;
}
/** No tree stands within this distance of any track of the day. */
export const CLEAR_M = 14;
const CELL = 6.5;
/** Woods along one run, more of them close by. A place always has the same tree,
 * whichever run is looked at. */
export function plantTrees(
  land: Land,
  along: readonly (readonly XZ[])[],
  options: { most?: number; reachM?: number } = {},
): Tree[] {
  const { most = 7000, reachM = 420 } = options,
    seed = land.seed + 4,
    toRun = nearLines(along),
    seen = new Set<string>(),
    trees: Tree[] = [];
  let last: XZ | null = null;
  for (const p of along.flat()) {
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 100) continue;
    last = p;
    const reach = Math.ceil((reachM + 60) / CELL),
      ci = Math.round(p[0] / CELL),
      cj = Math.round(p[1] / CELL);
    for (let i = ci - reach; i <= ci + reach; i++)
      for (let j = cj - reach; j <= cj + reach; j++) {
        const chance = hash(i, j, seed);
        // Most cells are empty, whatever is around them.
        if (chance > 0.72) continue;
        const key = `${i},${j}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const x = (i + 0.8 * (hash(i, j, seed + 1) - 0.5)) * CELL,
          z = (j + 0.8 * (hash(i, j, seed + 2) - 0.5)) * CELL,
          away = toRun(x, z).d;
        if (away > reachM) continue;
        const d = land.toTrack(x, z).d;
        if (d < CLEAR_M) continue;
        const wood =
            noise(x / 120, z / 120, seed + 1) +
            0.45 * noise(x / 38, z / 38, seed),
          // Woods come closest where a piste was cut through them.
          edge = 0.55 * (1 - step(20, 75, d)),
          thick =
            step(-0.45, 0.65, wood + edge) *
            (1 - 0.75 * step(60, reachM, away));
        if (chance > 0.72 * thick) continue;
        trees.push({
          x,
          z,
          y: 0,
          size:
            (0.7 + 0.75 * hash(i, j, seed + 3)) *
            // Young trees at the edge of the wood
            (0.55 + 0.45 * step(CLEAR_M, 34, d)),
          turn: 6.28 * hash(i, j, seed + 5),
          rank: hash(i, j, seed + 6),
        });
      }
  }
  // Too many are thinned out evenly, not cut off at some place.
  const kept =
    trees.length > most
      ? trees.sort((a, b) => a.rank - b.rank).slice(0, most)
      : trees;
  for (const t of kept) t.y = land.height(t.x, t.z) - 0.3;
  return kept;
}
