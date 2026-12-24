import type { MapRun } from "../messages";
const M = 111_194.93;
export interface Place {
  lon: number;
  lat: number;
  /** Direction of travel over the next seconds, in degrees from north. */
  bearing: number;
}
type Piece = MapRun["pieces"][number];
export const startOf = (run: MapRun) => run.pieces[0]?.[0]?.[2] ?? 0;
export const endOf = (run: MapRun) => run.pieces.at(-1)?.at(-1)?.[2] ?? 0;
/** Where the signal is lost at a time: the moment it returns, otherwise null. */
export function gapEnd(run: MapRun, seconds: number): number | null {
  for (let i = 1; i < run.pieces.length; i++)
    if (
      seconds > run.pieces[i - 1]!.at(-1)![2] &&
      seconds < run.pieces[i]![0]![2]
    )
      return run.pieces[i]![0]![2];
  return null;
}
/** Null while the signal is lost: nobody knows where the rider was. */
export function placeAt(run: MapRun, seconds: number): Place | null {
  const t = Math.min(endOf(run), Math.max(startOf(run), seconds)),
    piece = run.pieces.find(
      (p) => p.length > 1 && p[0]![2] <= t && p.at(-1)![2] >= t,
    );
  if (!piece) return null;
  const [lon, lat] = point(piece, t),
    first = piece[0]![2],
    last = piece.at(-1)![2];
  // A wide window follows the piste instead of swinging with every turn.
  let x = 0,
    y = 0;
  for (const half of [3, 5, 7]) {
    const a = point(piece, Math.max(first, Math.min(last - 2, t - half))),
      b = point(piece, Math.min(last, Math.max(first + 2, t + half)));
    x += (b[0] - a[0]) * Math.cos((lat * Math.PI) / 180) * M;
    y += (b[1] - a[1]) * M;
  }
  return { lon, lat, bearing: (Math.atan2(x, y) * 180) / Math.PI };
}
function point(piece: Piece, t: number): [number, number] {
  let a = 0,
    b = piece.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (piece[m]![2] <= t) a = m;
    else b = m;
  }
  const at = (i: number) => piece[Math.min(piece.length - 1, Math.max(0, i))]!,
    span = at(b)[2] - at(a)[2],
    f = span ? Math.min(1, Math.max(0, (t - at(a)[2]) / span)) : 0;
  // Smooth between the seconds of the track.
  return [0, 1].map((k) => {
    const [p, q, r, s] = [a - 1, a, b, b + 1].map((i) => at(i)[k]!) as [
      number,
      number,
      number,
      number,
    ];
    return (
      q +
      0.5 *
        f *
        (r - p + f * (2 * p - 5 * q + 4 * r - s + f * (3 * (q - r) + s - p)))
    );
  }) as [number, number];
}
/** The pieces as smooth lines with four points a second. Gaps stay open. */
export function smooth(run: MapRun): MapRun["pieces"] {
  const out: MapRun["pieces"] = [];
  for (const piece of run.pieces) {
    const from = piece[0]?.[2] ?? Infinity,
      to = piece.at(-1)?.[2] ?? 0;
    if (to <= from) continue;
    const line: Piece = [];
    for (let t = from; t < to; t += 0.25) line.push([...point(piece, t), t]);
    line.push([...point(piece, to), to]);
    out.push(line);
  }
  return out;
}
/** The way from one bearing to another by the shorter side. */
export const turnTo = (from: number, to: number, share: number) =>
  from + (((((to - from + 540) % 360) + 360) % 360) - 180) * share;
/** A point some metres away in a direction. */
export function ahead(p: Place, metres: number, bearing = p.bearing) {
  const r = (bearing * Math.PI) / 180;
  return {
    lon:
      p.lon + (Math.sin(r) * metres) / (M * Math.cos((p.lat * Math.PI) / 180)),
    lat: p.lat + (Math.cos(r) * metres) / M,
  };
}
