import { localMap } from "./geo";
import type { RideDay, TrackPoint } from "./types";
/** Shape only: metres on a flat map with an unknown origin, without times. */
export type Shape = [x: number, y: number][];
export interface MapPicture {
  /** Same order as the runs of the day. */
  runs: Shape[][];
}
export const HIDDEN_RADIUS_M = 300;
/**
 * The shapes a rider may put on a picture. Every point near the start or the end
 * of the day is left out, however often the rider came back there. Lifts, falls,
 * times and coordinates are never part of it.
 */
export function mapForPicture(
  day: RideDay,
  radiusM = HIDDEN_RADIUS_M,
): MapPicture {
  const pieces = day.segments.flatMap((s) => s.track).filter((p) => p.length),
    first = pieces[0]?.[0],
    last = pieces.at(-1)?.at(-1);
  if (!first || !last) return { runs: [] };
  const map = localMap(first.lat, first.lon),
    // Moved off the true points, so that the cut ends do not circle them exactly.
    centres = [first, last].map((p, i) => {
      const [x, y] = map.toXY(p.lat, p.lon),
        angle = noise(p.lat * 1e5 + i) * 2 * Math.PI,
        off = (0.2 + 0.3 * noise(p.lon * 1e5 + i)) * radiusM;
      return [x + off * Math.cos(angle), y + off * Math.sin(angle)] as const;
    });
  const hidden = ([x, y]: [number, number]) =>
    centres.some(([a, b]) => Math.hypot(x - a, y - b) < radiusM * 1.5);
  const runs = day.segments
    .filter((s) => s.kind === "run")
    .map((run) => run.track.flatMap((piece) => cut(piece, map.toXY, hidden)));
  const all = runs.flat(2),
    x0 = Math.min(...all.map((p) => p[0])),
    y0 = Math.min(...all.map((p) => p[1]));
  return {
    runs: runs.map((r) =>
      r.map((piece) =>
        piece.map(([x, y]) => [Math.round(x - x0), Math.round(y - y0)]),
      ),
    ),
  };
}
/** The points worth drawing: while someone stands, only the signal wanders. */
export const drawn = (piece: readonly TrackPoint[]) =>
  piece.filter((p, i) => p.moving || i === 0 || i === piece.length - 1);
function cut(
  piece: readonly TrackPoint[],
  toXY: (lat: number, lon: number) => [number, number],
  hidden: (p: [number, number]) => boolean,
): Shape[] {
  const out: Shape[] = [[]];
  for (const { lat, lon } of drawn(piece)) {
    const p = toXY(lat, lon);
    if (!hidden(p)) out.at(-1)!.push(p);
    else if (out.at(-1)!.length) out.push([]);
  }
  return out.filter((s) => s.length > 1);
}
/** The same day always gives the same offset; new ones could be averaged out. */
function noise(seed: number) {
  const v = Math.sin(seed * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}
