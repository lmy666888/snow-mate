import type { RideDay } from "./types";
const digits: Record<string, number> = {
  lat: 6,
  lon: 6,
  rhythm: 3,
  balance: 3,
  flow: 3,
  confidence: 2,
  altitudeConfidence: 2,
};
/** A day as short text for saving. Totals come from every point; only the drawn
 * line of the lifts is thinned out. */
export function compactDay(day: RideDay): string {
  const thin: RideDay = {
    ...day,
    segments: day.segments.map((s) => ({
      ...s,
      track: s.track.map((piece) =>
        piece.filter(
          (_, i) =>
            // The replay needs every second of a run.
            s.kind === "run" || i % 8 === 0 || i === piece.length - 1,
        ),
      ),
    })),
  };
  return JSON.stringify(thin, (key, value: unknown) =>
    typeof value === "number" && !Number.isInteger(value)
      ? Number(value.toFixed(digits[key] ?? 1))
      : value,
  );
}
