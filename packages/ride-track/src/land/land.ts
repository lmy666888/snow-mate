import { localMap } from "../geo";
import type { RunSegment } from "../types";
import { cells, nearLines, type Near } from "./lines";
import { noise, step } from "./noise";
/** Metres around one place: x to the east, z to the south, y above the sea. */
export interface LandPoint {
  x: number;
  z: number;
  y: number;
  /** Seconds since the start of the run. */
  s: number;
  moving: boolean;
}
/** One run. Pieces end where the signal was lost. */
export interface LandTrack {
  pieces: LandPoint[][];
  /** 0 to 1. A better height wins where two runs disagree. */
  trust: number;
}
/** "measured": the height comes from a sensor. "generated": it is made up. */
export type AreaKind = "measured" | "generated";
/**
 * Heights from elsewhere. A real elevation model, such as one from USGS, can be
 * put in here later. Drawing only ever sees a Land and does not change.
 * Outside its own area a source goes on with the heights of its edge.
 */
export interface Elevation {
  heightM(lat: number, lon: number): number;
  kind(lat: number, lon: number): AreaKind;
}
export interface Areas {
  /** The north-west corner and the size of a cell. */
  x: number;
  z: number;
  cellM: number;
  columns: number;
  rows: number;
  kinds: AreaKind[];
  /** Share of the cells that are measured. */
  measured: number;
}
export interface Land {
  /** `trackM` spares the search when the distance to the tracks is known. */
  height(x: number, z: number, trackM?: number): number;
  kind(x: number, z: number): AreaKind;
  /** Distance to the nearest track of the day. */
  toTrack(x: number, z: number): Near;
  areas(cellM?: number): Areas;
  /** Heights of different runs at one place, before they were joined. */
  conflicts: { places: number; largestM: number };
  /** Lowest and highest measured height. */
  range: [low: number, high: number];
  seed: number;
}
/** Snow this near to a line was ridden on. All else is a guess. */
export const MEASURED_M = 6;
/** Half as wide as the smooth piste around a track. */
export const PISTE_M = 11;
const GRADE_MAX = 0.9;
interface Node {
  x: number;
  z: number;
  y: number;
  /** Fall of the land here, as metres per metre to the east and south. */
  gx: number;
  gz: number;
  w: number;
  /** Which piece, and when. */
  piece: number;
  s: number;
}
/** The tracks of a day in metres around a place. */
export function landTracks(
  runs: readonly Pick<RunSegment, "track" | "startUs" | "altitudeConfidence">[],
  lat: number,
  lon: number,
): LandTrack[] {
  const map = localMap(lat, lon);
  return runs.map((run) => ({
    trust: run.altitudeConfidence,
    pieces: run.track.map((piece) =>
      piece.map((p) => {
        const [x, y] = map.toXY(p.lat, p.lon);
        return {
          x,
          z: -y,
          y: p.altitudeM,
          s: (p.timestampUs - run.startUs) / 1e6,
          moving: p.moving,
        };
      }),
    ),
  }));
}
/** Points of one piece every few metres: calm height, and the slope along the
 * middle of the way. The middle is the ride without its turns. */
function nodesOf(piece: readonly LandPoint[], id: number, trust: number) {
  const nodes: Node[] = [],
    // While someone stands, only the signal wanders.
    way = piece.filter((p, i) => p.moving || !i || i === piece.length - 1);
  if (!way.length) return nodes;
  const calm = (at: number, reach: number, seconds: number) => {
    let x = 0,
      z = 0,
      y = 0,
      s = 0,
      all = 0;
    for (
      let k = Math.max(0, at - reach);
      k <= at + reach && k < way.length;
      k++
    ) {
      const p = way[k]!,
        w = Math.exp(-0.5 * ((k - at) / seconds) ** 2);
      x += p.x * w;
      z += p.z * w;
      y += p.y * w;
      s += p.s * w;
      all += w;
    }
    return { x: x / all, z: z / all, y: y / all, s: s / all };
  };
  way.forEach((p, i) => {
    const last = nodes.at(-1);
    if (
      last &&
      i < way.length - 1 &&
      Math.hypot(p.x - last.x, p.z - last.z) < 5
    )
      return;
    const a = calm(Math.max(0, i - 5), 6, 3),
      b = calm(Math.min(way.length - 1, i + 5), 6, 3),
      dx = b.x - a.x,
      dz = b.z - a.z,
      long = Math.hypot(dx, dz),
      grade =
        long > 3
          ? Math.max(-GRADE_MAX, Math.min(GRADE_MAX, (b.y - a.y) / long))
          : 0;
    nodes.push({
      x: p.x,
      z: p.z,
      y: calm(i, 4, 1.5).y,
      gx: long ? (grade * dx) / long : 0,
      gz: long ? (grade * dz) / long : 0,
      w: Math.max(0.05, trust),
      piece: id,
      s: p.s,
    });
  });
  return nodes;
}
const NODE_CELL = 40;
function hashed(nodes: readonly Node[]) {
  const map = cells<Node>(NODE_CELL);
  for (const n of nodes) map.add(n.x, n.z, n);
  return map;
}
/** Two heights at one place cannot both be right. Every run moves towards the
 * others where they meet, and the change runs out slowly along its way. */
function join(pieces: Node[][]): Land["conflicts"] {
  const map = hashed(pieces.flat()),
    REACH_M = 12,
    /** How firmly a node without a neighbour keeps its height, and how stiff
     * the way is. Together a change fades out within about 80 m. */
    KEEP = 0.02,
    STIFF = 3;
  let places = 0,
    largestM = 0;
  for (let round = 0; round < 6; round++) {
    const moves = pieces.map((piece) => {
      const want = piece.map((n) => {
        let sum = 0,
          all = 0;
        map.near(n.x, n.z, 1, (o) => {
          if (o.piece === n.piece && Math.abs(o.s - n.s) < 30) return;
          const dx = n.x - o.x,
            dz = n.z - o.z,
            d = dx * dx + dz * dz;
          if (d > REACH_M * REACH_M) return;
          const w = o.w * Math.exp(-d / 50),
            miss = o.y + o.gx * dx + o.gz * dz - n.y;
          sum += w * miss;
          all += w;
          if (!round && d < 36) {
            if (Math.abs(miss) > 3) places++;
            largestM = Math.max(largestM, Math.abs(miss));
          }
        });
        return { move: sum / (all + n.w), firm: KEEP + Math.min(1, all) };
      });
      // Smooth line through the wishes: one pass down, one pass back
      const c: number[] = [],
        d: number[] = [];
      want.forEach(({ move, firm }, i) => {
        const a = i ? -STIFF : 0,
          b = i < want.length - 1 ? -STIFF : 0,
          m = firm - a - b - a * (c[i - 1] ?? 0);
        c.push(b / m);
        d.push((firm * move - a * (d[i - 1] ?? 0)) / m);
      });
      for (let i = d.length - 2; i >= 0; i--) d[i]! -= c[i]! * d[i + 1]!;
      return d;
    });
    pieces.forEach((piece, i) =>
      piece.forEach((n, k) => (n.y += moves[i]![k]!)),
    );
  }
  return { places, largestM };
}
/** Which way the land falls. Along the way it is measured. To the sides it
 * follows from the turns and from other runs near by, or stays level. */
function fall(nodes: readonly Node[]) {
  const map = hashed(nodes),
    /** Worth of the slope along the way, in square metres of evidence. */
    PRIOR = 2500,
    out = nodes.map((n) => {
      let xx = PRIOR,
        zz = PRIOR,
        xz = 0,
        xy = PRIOR * n.gx,
        zy = PRIOR * n.gz;
      map.near(n.x, n.z, 1, (o) => {
        const dx = o.x - n.x,
          dz = o.z - n.z,
          w = (o.w / n.w) * Math.exp(-(dx * dx + dz * dz) / 1250),
          dy = o.y - n.y;
        xx += w * dx * dx;
        zz += w * dz * dz;
        xz += w * dx * dz;
        xy += w * dx * dy;
        zy += w * dz * dy;
      });
      const det = xx * zz - xz * xz,
        gx = (xy * zz - zy * xz) / det,
        gz = (zy * xx - xy * xz) / det,
        k = Math.min(1, GRADE_MAX / (Math.hypot(gx, gz) || 1));
      return [gx * k, gz * k] as const;
    });
  nodes.forEach((n, i) => ([n.gx, n.gz] = out[i]!));
}
/** One node for each cell: many laps on one piste cost no more than one. */
function thin(nodes: readonly Node[], sizeM: number): Node[] {
  const sums = new Map<string, Node>();
  for (const n of nodes) {
    const key = `${Math.floor(n.x / sizeM)},${Math.floor(n.z / sizeM)}`,
      s = sums.get(key);
    if (!s) sums.set(key, { ...n });
    else {
      const f = n.w / (s.w + n.w),
        mix = (a: number, b: number) => a + (b - a) * f;
      Object.assign(s, {
        x: mix(s.x, n.x),
        z: mix(s.z, n.z),
        y: mix(s.y, n.y),
        gx: mix(s.gx, n.gx),
        gz: mix(s.gz, n.gz),
        w: s.w + n.w,
      });
    }
  }
  return [...sums.values()].map((n) => ({ ...n, w: Math.min(1, n.w) }));
}
/**
 * A snow surface for the runs of one day. On the tracks it lies at the measured
 * height. The rest is made up from the seed: the same day gives the same land.
 */
export function buildLand(
  tracks: readonly LandTrack[],
  options: {
    seed?: number;
    /** Where x and z are 0. Needed to ask `elevation`. */
    lat?: number;
    lon?: number;
    elevation?: Elevation;
  } = {},
): Land {
  const { seed = 7, elevation } = options,
    map = localMap(options.lat ?? 0, options.lon ?? 0),
    pieces: Node[][] = [];
  for (const { pieces: list, trust } of tracks)
    for (const piece of list) {
      const nodes = nodesOf(piece, pieces.length, trust);
      if (nodes.length) pieces.push(nodes);
    }
  const conflicts = join(pieces),
    all = pieces.flat();
  if (!all.length) throw new Error("a land needs a track");
  fall(all);
  const close = thin(all, 5),
    wide = thin(all, 70),
    near = hashed(close),
    toTrack = nearLines(
      tracks.flatMap((t) =>
        t.pieces.map((p) => p.map(({ x, z }) => [x, z] as const)),
      ),
    ),
    ys = all.map((n) => n.y),
    range: Land["range"] = [
      ys.reduce((a, b) => Math.min(a, b)),
      ys.reduce((a, b) => Math.max(a, b)),
    ];
  const place = (x: number, z: number) => map.toLatLon(x, -z);
  /** The shape of the whole slope: higher above the runs, lower below them. */
  function broad(x: number, z: number) {
    let sum = 0,
      weights = 0;
    for (const n of wide) {
      const dx = x - n.x,
        dz = z - n.z,
        r = dx * dx + dz * dz + 8100,
        w = n.w / (r * Math.sqrt(r));
      sum += w * (n.y + 160 * Math.tanh((n.gx * dx + n.gz * dz) / 160));
      weights += w;
    }
    return sum / weights;
  }
  const base = (x: number, z: number) =>
      elevation ? elevation.heightM(...place(x, z)) : broad(x, z),
    bases = new Map(close.map((n) => [n, base(n.x, n.z)])),
    /** How far measured heights change the land around them. */
    [from, to] = elevation ? [90, EXACT] : [30, 112];
  function height(x: number, z: number, d = toTrack(x, z).d) {
    const ground = base(x, z);
    let y = ground;
    if (d < to) {
      let sum = 0,
        weights = 0;
      // Nodes much farther away than the nearest one hardly count.
      near.near(x, z, Math.ceil((d + 25) / NODE_CELL), (n) => {
        const dx = x - n.x,
          dz = z - n.z,
          w = n.w / (dx * dx + dz * dz + 16) ** 2;
        // A known mountain keeps its shape and only moves up or down.
        sum +=
          w *
          (elevation
            ? n.y - bases.get(n)!
            : n.y + n.gx * dx + n.gz * dz - ground);
        weights += w;
      });
      if (weights) y += (sum / weights) * (1 - step(from, to, d));
    }
    if (elevation?.kind(...place(x, z)) === "measured") return y;
    const far = step(900, 4200, d),
      wild = step(PISTE_M, 70, d);
    if (wild) {
      y +=
        wild *
        (6 * noise(x / 95, z / 95, seed) +
          // Small shapes end where the net is too wide for them.
          2.2 * noise(x / 31, z / 31, seed + 1) * (1 - step(250, 700, d)) +
          0.7 * noise(x / 11, z / 11, seed + 2) * (1 - step(60, 120, d)));
      if (!elevation)
        y +=
          step(60, 700, d) *
          (70 * noise(x / 640, z / 640, seed + 5) +
            26 * noise(x / 240, z / 240, seed + 6));
    }
    if (far) {
      const ridge = 1 - Math.abs(noise(x / 1500, z / 1500, seed + 3)),
        crest = 1 - Math.abs(noise(x / 520, z / 520, seed + 4));
      y += far * (1150 * ridge ** 2.4 + 330 * crest ** 2 - 420);
    }
    // A low bank along the piste
    return y + 0.9 * step(PISTE_M - 2, PISTE_M + 5, d);
  }
  const kind = (x: number, z: number): AreaKind =>
    toTrack(x, z).d <= MEASURED_M ||
    elevation?.kind(...place(x, z)) === "measured"
      ? "measured"
      : "generated";
  return {
    height,
    kind,
    toTrack,
    conflicts,
    range,
    seed,
    areas(cellM = 10) {
      const margin = 100,
        xs = all.map((n) => n.x),
        zs = all.map((n) => n.z),
        low = (v: number[]) => v.reduce((a, b) => Math.min(a, b)) - margin,
        high = (v: number[]) => v.reduce((a, b) => Math.max(a, b)) + margin,
        x = low(xs),
        z = low(zs),
        columns = Math.ceil((high(xs) - x) / cellM),
        rows = Math.ceil((high(zs) - z) / cellM),
        kinds = Array.from({ length: columns * rows }, (_, i) =>
          kind(
            x + ((i % columns) + 0.5) * cellM,
            z + (Math.floor(i / columns) + 0.5) * cellM,
          ),
        );
      return {
        x,
        z,
        cellM,
        columns,
        rows,
        kinds,
        measured: kinds.filter((k) => k === "measured").length / kinds.length,
      };
    },
  };
}
const EXACT = 120;
/** A square grid of heights from its south-west corner, smooth in between. */
export function gridElevation(
  grid: {
    lat: number;
    lon: number;
    cellM: number;
    size: number;
    heights: readonly number[];
  },
  kind: AreaKind,
): Elevation {
  const map = localMap(grid.lat, grid.lon),
    clamp = (i: number) => Math.min(grid.size - 1, Math.max(0, i)),
    cell = (column: number, row: number) =>
      grid.heights[clamp(row) * grid.size + clamp(column)]!,
    curve = (a: number, b: number, c: number, d: number, f: number) =>
      b +
      0.5 *
        f *
        (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  return {
    kind: () => kind,
    heightM(lat, lon) {
      const [x, y] = map.toXY(lat, lon),
        u = clamp(x / grid.cellM),
        v = clamp(y / grid.cellM),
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
    },
  };
}
