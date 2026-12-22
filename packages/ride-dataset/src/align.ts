/** Clock alignment from shared events: three knocks on the board at the start
 * and at the end of a run. The same fit serves sensor-to-video and
 * node-to-node. */
export interface SyncPair {
  event: "start" | "end";
  knock: 1 | 2 | 3;
  referenceUs: number;
  targetUs: number;
}
export interface ClockFit {
  /** offset_only: a single event cannot show drift, which is assumed zero. */
  status: "none" | "offset_only" | "offset_and_drift";
  /** target = targetUs + rate * (reference - referenceUs) */
  referenceUs: number;
  targetUs: number;
  rate: number;
  driftPpm: number | null;
  /** target minus fitted target, per pair. */
  residualsUs: number[];
  maxResidualUs: number | null;
  /** False when there are no more pairs than fitted values: the residuals are
   * then zero whatever the error. */
  residualsMeaningful: boolean;
  warnings: ClockWarning[];
}
export type ClockWarning =
  | "single_event"
  | "residuals_not_meaningful"
  | "implausible_drift"
  | "large_residual";
/** More than any plausible pair of clocks. Usually a wrong knock, or a video
 * whose playback speed was changed, such as slow motion. */
export const MAX_DRIFT_PPM = 30_000;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export function fitClock(
  pairs: readonly SyncPair[],
  frameUs = 1_000_000 / 30,
): ClockFit {
  if (!pairs.length)
    return {
      status: "none",
      referenceUs: 0,
      targetUs: 0,
      rate: 1,
      driftPpm: null,
      residualsUs: [],
      maxResidualUs: null,
      residualsMeaningful: false,
      warnings: [],
    };
  const x = pairs.map((p) => p.referenceUs),
    y = pairs.map((p) => p.targetUs),
    referenceUs = mean(x),
    targetUs = mean(y),
    // Knocks of one event are too close together to measure drift.
    both = new Set(pairs.map((p) => p.event)).size === 2;
  let rate = 1;
  if (both) {
    let xy = 0,
      xx = 0;
    x.forEach((v, i) => {
      xy += (v - referenceUs) * (y[i] - targetUs);
      xx += (v - referenceUs) ** 2;
    });
    rate = xx ? xy / xx : 1;
  }
  const residualsUs = x.map(
      (v, i) => y[i] - (targetUs + rate * (v - referenceUs)),
    ),
    maxResidualUs = Math.max(...residualsUs.map(Math.abs)),
    residualsMeaningful = pairs.length > (both ? 2 : 1),
    driftPpm = both ? (rate - 1) * 1e6 : null,
    warnings: ClockWarning[] = [];
  if (!both) warnings.push("single_event");
  if (!residualsMeaningful) warnings.push("residuals_not_meaningful");
  if (driftPpm !== null && Math.abs(driftPpm) > MAX_DRIFT_PPM)
    warnings.push("implausible_drift");
  if (maxResidualUs > frameUs) warnings.push("large_residual");
  return {
    status: both ? "offset_and_drift" : "offset_only",
    referenceUs,
    targetUs,
    rate,
    driftPpm,
    residualsUs,
    maxResidualUs,
    residualsMeaningful,
    warnings,
  };
}
/** Null when the clocks are not aligned; never an unaligned guess. */
export function toTargetUs(fit: ClockFit, referenceUs: number): number | null {
  return fit.status === "none"
    ? null
    : fit.targetUs + fit.rate * (referenceUs - fit.referenceUs);
}
export function toReferenceUs(fit: ClockFit, targetUs: number): number | null {
  return fit.status === "none" || !(fit.rate > 0)
    ? null
    : fit.referenceUs + (targetUs - fit.targetUs) / fit.rate;
}
/** Pairs the same knocks seen by two clocks, e.g. two nodes on one board. */
export function pairKnocks(
  event: SyncPair["event"],
  reference: readonly number[],
  target: readonly number[],
): SyncPair[] {
  return reference.slice(0, Math.min(3, target.length)).map((us, i) => ({
    event,
    knock: (i + 1) as SyncPair["knock"],
    referenceUs: Math.round(us),
    targetUs: Math.round(target[i]),
  }));
}
