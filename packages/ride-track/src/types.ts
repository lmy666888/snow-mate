import type { DataOrigin, MotionSample } from "@snowmate/sensor-protocol";
export const RIDE_TRACK_VERSION = "1.0.0" as const;

/** All times are integer microseconds on the session clock. */
export interface GpsFix {
  timestampUs: number;
  lat: number;
  lon: number;
  /** Radius the phone reports, in metres. */
  accuracyM: number;
  altitudeM: number | null;
}
export interface PressureSample {
  timestampUs: number;
  hPa: number;
}
/** Phone IMU. The phone may sit in a pocket at any angle. */
export type PhoneMotion = Pick<
  MotionSample,
  "timestampUs" | "acceleration" | "angularVelocity"
>;
/** 200 ms of phone motion. A whole day at full rate would not fit in memory. */
export interface MotionWindow {
  timestampUs: number;
  meanMps2: number;
  peakMps2: number;
  /** Spread of the acceleration, in m/s². */
  shakeMps2: number;
  /** Turning about the vertical, in rad/s. Positive is left. */
  yawRadps: number;
  /** Mean size of the angular velocity, in rad/s. */
  spinRadps: number;
}
export interface RideInput {
  origin: DataOrigin;
  gps: readonly GpsFix[];
  pressure: readonly PressureSample[];
  motion: readonly MotionWindow[];
}

export interface TrackPoint {
  timestampUs: number;
  lat: number;
  lon: number;
  altitudeM: number;
  speedMps: number;
  /** False while standing. Distance only counts between moving points. */
  moving: boolean;
}
export interface Gap {
  startUs: number;
  endUs: number;
}
export type TrackAction =
  "linked_turns" | "straight_glide" | "air" | "stationary";
export interface ActionSegment extends Gap {
  action: TrackAction;
  /** Turns in linked_turns, otherwise 1. */
  count: number;
}
/** A guess from motion alone. Never use it to call for help or to decide not to. */
export interface PossibleFall {
  timestampUs: number;
  confidence: number;
  /** Null when the signal was lost at that moment. */
  lat: number | null;
  lon: number | null;
}
/** What a scorer may use. Speed, distance and duration are left out on purpose. */
export interface ScoreFeatures {
  turns: number;
  /** 1 when all turns take equally long. */
  rhythm: number;
  /** 1 when left and right turns take equally long. */
  balance: number;
  /** Share of the moving time spent in linked turns. */
  flow: number;
}
export interface RunScore {
  /** 0 to 100, or null when there is too little to judge. */
  value: number | null;
  scorer: string;
  /** True until a validated model replaces the demo rules. */
  demo: boolean;
}
export interface RunScorer {
  id: string;
  demo: boolean;
  score(features: ScoreFeatures): number | null;
}
interface SegmentBase extends Gap {
  /** Pieces are split where the signal was lost. Nothing is drawn in between. */
  track: TrackPoint[][];
  gaps: Gap[];
}
export interface LiftSegment extends SegmentBase {
  kind: "lift";
  direction: "up" | "down";
}
export interface RunSegment extends SegmentBase {
  kind: "run";
  number: number;
  /** Along the slope, only while sliding and only where the signal was good. */
  distanceM: number;
  dropM: number;
  durationS: number;
  movingS: number;
  averageMps: number;
  /** For display. It never affects a score. */
  topMps: number;
  actions: ActionSegment[];
  possibleFalls: PossibleFall[];
  features: ScoreFeatures;
  score: RunScore;
  /** How complete and precise the data was, 0 to 1. Not the accuracy of the score. */
  confidence: number;
  /** How far the heights can be trusted, 0 to 1. Lower without air pressure. */
  altitudeConfidence: number;
}
export interface RideDay {
  version: typeof RIDE_TRACK_VERSION;
  origin: DataOrigin;
  distanceM: number;
  dropM: number;
  movingS: number;
  segments: (RunSegment | LiftSegment)[];
}
