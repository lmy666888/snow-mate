/** JSON-compatible contracts and stream checks. No simulator, BLE or inference.
 * 2.0.0: sessions hold one or more nodes, each with its own sequence and clock. */
export const SENSOR_PROTOCOL_VERSION = "2.0.0" as const;
export type DataOrigin = "synthetic" | "real_unverified" | "real_verified";
export type RidingStance = "Regular" | "Goofy";
export const nodePlacements = [
  "board",
  "front_boot",
  "waist",
  "goggle",
] as const;
export type NodePlacement = (typeof nodePlacements)[number];
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}
/** m/s² specific force including gravity, rad/s angular velocity, in the node's frame.
 * sequence and timestampUs are scoped to deviceId; never compare them across
 * nodes without applying each node's clock mapping. */
export interface MotionSample {
  deviceId: string;
  sequence: number;
  /** Nonnegative integer microseconds on the node's own monotonic clock. */
  timestampUs: number;
  acceleration: Vector3;
  angularVelocity: Vector3;
}
/** Forward speed along the board, on the session clock. */
export interface SpeedSample {
  timestampUs: number;
  forwardMps: number;
  accuracyMps: number | null;
  source: "synthetic" | "gps";
}
export interface SensorProvider {
  connect(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(callback: (sample: MotionSample) => void): () => void;
}
export interface CalibrationMetadata {
  id: string;
  revision: string;
  deviceId: string;
  calibratedAtUtc: string;
  firmwareVersion: string;
  placement: NodePlacement;
  orientationQuaternion: { x: number; y: number; z: number; w: number };
  accelerationBias: Vector3;
  gyroBias: Vector3;
  gravityReferenceMps2: number;
  status: "uncalibrated" | "unverified" | "validated";
}
export interface NodeClock {
  source: "monotonic";
  /** Session time = node time + offsetUs, before drift correction. */
  offsetUs: number;
  /** Null until measured against the session clock. */
  driftPpm: number | null;
  uncertaintyUs: number | null;
}
export interface NodeQuality {
  expectedSamples: number;
  receivedSamples: number;
  missingSamples: number;
  rejectedSamples: number;
  measuredHz: number | null;
  jitterRmsUs: number | null;
}
export interface SensorNode {
  deviceId: string;
  placement: NodePlacement;
  /** board_xyz: +X nose, +Y left facing nose, +Z top sheet. Body-worn nodes
   * stay in sensor_xyz unless a calibration maps them. */
  frame: "board_xyz" | "sensor_xyz";
  nominalHz: number;
  clock: NodeClock;
  calibration: CalibrationMetadata | null;
  quality: NodeQuality;
}
export interface MotionSession {
  id: string;
  ownerId: string;
  protocolVersion: typeof SENSOR_PROTOCOL_VERSION;
  origin: DataOrigin;
  stance: RidingStance;
  startedAtUtc: string;
  endedAtUtc: string | null;
  units: { acceleration: "m/s2"; angularVelocity: "rad/s"; time: "us" };
  nodes: SensorNode[];
  simulation?: { seed: number; scenario: string };
}
/** Checks each node's stream independently; delivery may interleave nodes. */
export function validateNodeStreams(
  nodes: readonly SensorNode[],
  samples: readonly MotionSample[],
): string[] {
  const errors: string[] = [],
    last = new Map<string, MotionSample | null>();
  for (const node of nodes) {
    if (last.has(node.deviceId))
      errors.push(`${node.deviceId}: duplicate node`);
    last.set(node.deviceId, null);
  }
  for (const s of samples) {
    const previous = last.get(s.deviceId);
    if (previous === undefined) errors.push(`${s.deviceId}: unknown node`);
    else if (
      ![s.sequence, s.timestampUs].every(
        (v) => Number.isSafeInteger(v) && v >= 0,
      )
    )
      errors.push(
        `${s.deviceId}: sequence and timestampUs must be nonnegative integers`,
      );
    else if (previous && s.sequence <= previous.sequence)
      errors.push(`${s.deviceId}: sequence ${s.sequence} does not advance`);
    else if (previous && s.timestampUs <= previous.timestampUs)
      errors.push(`${s.deviceId}: timestamp ${s.timestampUs} does not advance`);
    else last.set(s.deviceId, s);
  }
  return errors;
}
export interface MotionEvent {
  id: string;
  sessionId: string;
  origin: DataOrigin;
  timestampUs: number;
  type: "heel_turn" | "toe_turn" | "gap" | "disconnect";
  algorithmVersion: string;
  confidence: number | null;
}
export interface MotionFeatures {
  sessionId: string;
  origin: DataOrigin;
  window: { startUs: number; endUs: number };
  algorithmVersion: string;
  sampleCount: number;
  missingFraction: number;
  rollRangeDeg: number | null;
  angularSpeedRadPerSec: number | null;
  limitations: string[];
}
export interface CoachReport {
  id: string;
  sessionId: string;
  origin: DataOrigin;
  generatedAtUtc: string;
  modelVersion: string;
  algorithmVersion: string;
  validationStatus: "unvalidated" | "research_only" | "validated";
  evidenceEventIds: string[];
  explanation: string;
  recommendations: string[];
  limitations: string[];
}
