import type {
  DataOrigin,
  NodePlacement,
  RidingStance,
} from "@snowmate/sensor-protocol";
import type { SyncPair } from "./align";

/** One recorded run with its labels. Specification:
 * docs/hardware-lab/RIDE_DATASET.md */
export const RIDE_SCHEMA = "snowmate.ride" as const;
export const RIDE_DATASET_VERSION = "1.0.0" as const;

export const rideActions = [
  "heel_sideslip",
  "heel_falling_leaf",
  "toe_sideslip",
  "toe_falling_leaf",
  "edge_change_heel_to_toe",
  "edge_change_toe_to_heel",
  "linked_turn_heel",
  "linked_turn_toe",
  "carve_heel",
  "carve_toe",
  "straight_glide",
  "fall",
  "stationary",
  "other",
] as const;
export type RideAction = (typeof rideActions)[number];
export const riderLevels = [
  "first_time",
  "beginner",
  "intermediate",
  "advanced",
  "instructor",
] as const;
export const snowConditions = [
  "groomed",
  "hard_pack",
  "ice",
  "soft",
  "powder",
  "slush",
  "indoor",
] as const;
export const slopeGrades = ["green", "blue", "black", "double_black"] as const;
export const consentStatuses = [
  "not_recorded",
  "granted",
  "withdrawn",
] as const;

export interface RideConsent {
  status: (typeof consentStatuses)[number];
  /** YYYY-MM-DD, and the version of the signed form. The form itself, with the
   * rider's name, never goes in this file. */
  recordedOn: string | null;
  formVersion: string | null;
}
export interface RideNode {
  deviceId: string;
  logSessionId: string;
  logFile: string;
  placement: NodePlacement;
  nominalHz: number;
  /** First and last sample on this node's own clock. */
  startUs: number;
  endUs: number;
  /** Maps the reference node's clock to this node's. Empty for the reference. */
  sync: SyncPair[];
}
export interface RideVideo {
  fileName: string;
  durationUs: number;
  fps: number;
  /** Maps the reference node's clock to video time. */
  sync: SyncPair[];
}
export interface RideLabel {
  id: string;
  /** timestampUs of the reference node, nodes[0]. */
  startUs: number;
  endUs: number;
  action: RideAction;
  /** 1 (poor) to 5 (good), or null when not judged. */
  quality: number | null;
  annotator: string;
  /** The alignment this label was made or confirmed with, see alignmentId. */
  alignment: string | null;
  note: string;
}
export interface Ride {
  schema: typeof RIDE_SCHEMA;
  version: typeof RIDE_DATASET_VERSION;
  id: string;
  origin: Extract<DataOrigin, "synthetic" | "real_unverified">;
  /** Null values are not filled in yet; they block training export. */
  rider: { id: string | null; level: (typeof riderLevels)[number] | null };
  stance: RidingStance | null;
  conditions: {
    snow: (typeof snowConditions)[number] | null;
    slope: (typeof slopeGrades)[number] | null;
  };
  equipment: {
    board: string | null;
    boardLengthCm: number | null;
    boots: string | null;
  };
  consent: RideConsent;
  nodes: RideNode[];
  video: RideVideo | null;
  labels: RideLabel[];
}
