import { alignmentProblems, fitClock, type ClockFit } from "./align";
import { labelsToReview } from "./review";
import {
  RIDE_DATASET_VERSION,
  type Ride,
  type RideLabel,
  type RideNode,
} from "./schema";
import { validateRide } from "./validate";

export const TRAINING_SCHEMA = "snowmate.training" as const;
type Alignment = Pick<
  ClockFit,
  "status" | "driftPpm" | "maxResidualUs" | "residualsMeaningful" | "warnings"
>;
/** What leaves the annotation tool: no notes and no video name. */
export interface TrainingRide {
  id: string;
  origin: Ride["origin"];
  rider: { id: string; level: NonNullable<Ride["rider"]["level"]> };
  stance: NonNullable<Ride["stance"]>;
  conditions: Ride["conditions"];
  equipment: Ride["equipment"];
  consent: Ride["consent"] & { status: "granted" };
  nodes: RideNode[];
  videoAlignment: Alignment | null;
  labels: Omit<RideLabel, "note" | "alignment">[];
}
export interface TrainingExport {
  schema: typeof TRAINING_SCHEMA;
  version: typeof RIDE_DATASET_VERSION;
  rides: TrainingRide[];
}
/** Several nodes describe one movement, so they must agree closely. */
export const NODE_LIMIT_US = 10_000;
/** Reasons why a ride may not be used for training; empty when it may. */
export function trainingBlockers(ride: Ride): string[] {
  const errors = validateRide(ride);
  if (errors.length) return errors;
  const reasons: string[] = [];
  if (ride.consent.status !== "granted")
    reasons.push(
      ride.consent.status === "withdrawn"
        ? "consent was withdrawn"
        : "consent is not recorded",
    );
  if (!ride.rider.id) reasons.push("rider ID is missing");
  if (!ride.rider.level) reasons.push("rider level is missing");
  if (!ride.stance) reasons.push("stance is missing");
  if (!ride.labels.length) reasons.push("there are no labels");
  if (ride.video) {
    const problems = alignmentProblems(ride.video.sync, 1e6 / ride.video.fps);
    if (problems.length) reasons.push(`video: ${problems.join(", ")}`);
  }
  ride.nodes.slice(1).forEach((n) => {
    const problems = alignmentProblems(n.sync, NODE_LIMIT_US);
    if (problems.length)
      reasons.push(`node ${n.deviceId}: ${problems.join(", ")}`);
  });
  const waiting = labelsToReview(ride).length;
  if (waiting)
    reasons.push(
      `${waiting} ${waiting === 1 ? "label needs" : "labels need"} review after an alignment change`,
    );
  return reasons;
}
/** The only way to build a training file. Throws instead of skipping a ride,
 * so nobody mistakes a partial file for a complete one. */
export function exportForTraining(rides: readonly Ride[]): TrainingExport {
  return {
    schema: TRAINING_SCHEMA,
    version: RIDE_DATASET_VERSION,
    rides: rides.map((ride) => {
      const blockers = trainingBlockers(ride);
      if (blockers.length)
        throw new Error(`${ride.id}: ${blockers.join("; ")}`);
      const fit = ride.video
        ? fitClock(ride.video.sync, 1e6 / ride.video.fps)
        : null;
      return {
        id: ride.id,
        origin: ride.origin,
        rider: { id: ride.rider.id!, level: ride.rider.level! },
        stance: ride.stance!,
        conditions: ride.conditions,
        equipment: ride.equipment,
        consent: { ...ride.consent, status: "granted" },
        nodes: ride.nodes,
        videoAlignment: fit && {
          status: fit.status,
          driftPpm: fit.driftPpm,
          maxResidualUs: fit.maxResidualUs,
          residualsMeaningful: fit.residualsMeaningful,
          warnings: fit.warnings,
        },
        labels: ride.labels.map(
          ({ note: _note, alignment: _alignment, ...label }) => label,
        ),
      };
    }),
  };
}
