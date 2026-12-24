import {
  altitudeOf,
  compactDay,
  localMap,
  type RideDay,
} from "@snowmate/ride-track";
import { analyseRecording } from "./analyse";
import type { Recording } from "./read";
/** Saved results with another number are worked out again. */
export const SUMMARY_VERSION = 1;
/** Seconds since the start, metres east and north of the first fix, altitude. */
export type TracePoint = [s: number, x: number, y: number, z: number | null];
/** All that the screens need. Small enough to save beside the recording. */
export interface Summary {
  version: typeof SUMMARY_VERSION;
  check: Omit<Recording, "input" | "events">;
  day: RideDay;
  /** The whole way, also outside runs. A new piece starts after every gap. */
  trace: TracePoint[][];
}
const GAP_US = 5e6,
  ACCURACY_M = 30,
  /** Enough for a phone screen, however long the day was. */
  POINTS = 2500;
export function summarise(recording: Recording): Summary {
  const { input, events: _, ...check } = recording;
  return {
    version: SUMMARY_VERSION,
    check,
    day: JSON.parse(compactDay(analyseRecording(recording))) as RideDay,
    trace: traceOf(input),
  };
}
function traceOf({ gps, pressure }: Recording["input"]): TracePoint[][] {
  const fixes = gps.filter((f) => f.accuracyM <= ACCURACY_M),
    first = fixes[0];
  if (!first) return [];
  const map = localMap(first.lat, first.lon),
    step = Math.ceil(fixes.length / POINTS),
    pieces: (typeof fixes)[] = [];
  fixes.forEach((f, i) => {
    if (!i || f.timestampUs - fixes[i - 1]!.timestampUs > GAP_US)
      pieces.push([]);
    pieces.at(-1)!.push(f);
  });
  // Air pressure shows height differences well, GPS shows the level.
  let k = 0;
  const air = fixes.map((f) => {
    while (
      k + 1 < pressure.length &&
      pressure[k + 1]!.timestampUs <= f.timestampUs
    )
      k++;
    const p = pressure[k];
    return p && Math.abs(p.timestampUs - f.timestampUs) <= GAP_US
      ? altitudeOf(p.hPa)
      : null;
  });
  const shifts = fixes
      .flatMap((f, i) =>
        f.altitudeM === null || air[i] === null ? [] : f.altitudeM - air[i]!,
      )
      .sort((a, b) => a - b),
    level = shifts[shifts.length >> 1] ?? 0;
  let n = 0;
  return pieces.map((piece) =>
    piece.flatMap((f, i): TracePoint[] => {
      const height = air[n++];
      if (i % step && i !== piece.length - 1) return [];
      const [x, y] = map.toXY(f.lat, f.lon),
        z =
          height === null || height === undefined
            ? f.altitudeM
            : height + level;
      return [
        [
          Math.round(f.timestampUs / 1e6),
          Math.round(x),
          Math.round(y),
          z === null ? null : Math.round(z),
        ],
      ];
    }),
  );
}
