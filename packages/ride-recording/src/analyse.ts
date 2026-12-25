import { analyseDay, type RideDay, type RideInput } from "@snowmate/ride-track";
import type { Recording } from "./read";
/** After this long without any data, what happened in between is unknown. */
const SPLIT_US = 60e6;
/**
 * Runs the normal analysis on each unbroken stretch. A run or lift is never
 * stretched over a time in which the phone recorded nothing.
 */
export function analyseRecording({
  input,
  interruptions,
}: Pick<Recording, "input" | "interruptions">): RideDay {
  const cuts = interruptions.filter((g) => g.endUs - g.startUs > SPLIT_US);
  if (!cuts.length) return analyseDay(input);
  const days = [...cuts, null].map((cut, i) => {
    const from = i ? cuts[i - 1]!.endUs : -Infinity,
      to = cut?.startUs ?? Infinity,
      inside = <T extends { timestampUs: number }>(all: readonly T[]) =>
        all.filter((s) => s.timestampUs >= from && s.timestampUs <= to);
    return analyseDay({
      origin: input.origin,
      gps: inside(input.gps),
      pressure: inside(input.pressure),
      motion: inside(input.motion),
    } satisfies RideInput);
  });
  let runs = 0;
  const total = (key: "distanceM" | "dropM" | "movingS") =>
    days.reduce((sum, d) => sum + d[key], 0);
  return {
    version: days[0]!.version,
    origin: input.origin,
    distanceM: total("distanceM"),
    dropM: total("dropM"),
    movingS: total("movingS"),
    segments: days
      .flatMap((d) => d.segments)
      .map((s) => (s.kind === "run" ? { ...s, number: ++runs } : s)),
  };
}
