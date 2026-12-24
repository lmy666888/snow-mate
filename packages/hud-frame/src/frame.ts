import type { DataOrigin } from "@snowmate/sensor-protocol";
/**
 * One moment of a ride as a display shows it. The 3D replay and future goggles
 * use the same frames. A reader accepts any 1.x frame and ignores nothing:
 * unknown fields make a frame invalid, so that a typo cannot go unnoticed.
 */
export const HUD_FRAME_VERSION = "1.0.0" as const;
export const hudActions = [
  "left_turn",
  "right_turn",
  "straight_glide",
  "air",
  "stationary",
  "unknown",
] as const;
export type HudAction = (typeof hudActions)[number];
/** Codes, not sentences: each display words them in its own language. */
export const hudHints = [
  "keep_flow",
  "even_rhythm",
  "start_turn",
  "slow_down",
] as const;
export type HudHint = (typeof hudHints)[number];
export const edgeSources = ["board_sensor", "track_estimate"] as const;
export interface HudFrame {
  version: string;
  origin: DataOrigin;
  /** Only replays exist. Showing frames to someone who rides is not approved. */
  use: "replay";
  /** Integer microseconds on the session clock. */
  timestampUs: number;
  action: HudAction;
  /** Angle of the board on its edge, 0 to 90. Null when it is not known. */
  edge: { degrees: number; source: (typeof edgeSources)[number] } | null;
  speedMps: number | null;
  /** What to try next. */
  hint: HudHint | null;
  score: { value: number; demo: boolean } | null;
  /** How complete the data behind this frame is, 0 to 1. */
  confidence: number;
}
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const hasOnly = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every((k) => k in v);
const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && v >= min && v <= max;
const oneOf = (list: readonly string[], v: unknown) =>
  typeof v === "string" && list.includes(v);
/** Returns the frame, or null when it is broken or from another major version. */
export function readHudFrame(value: unknown): HudFrame | null {
  if (
    !isObject(value) ||
    !hasOnly(value, [
      "version",
      "origin",
      "use",
      "timestampUs",
      "action",
      "edge",
      "speedMps",
      "hint",
      "score",
      "confidence",
    ])
  )
    return null;
  const { edge, score } = value;
  const ok =
    typeof value.version === "string" &&
    /^1\.\d+\.\d+$/.test(value.version) &&
    oneOf(["synthetic", "real_unverified", "real_verified"], value.origin) &&
    value.use === "replay" &&
    Number.isSafeInteger(value.timestampUs) &&
    (value.timestampUs as number) >= 0 &&
    oneOf(hudActions, value.action) &&
    (edge === null ||
      (isObject(edge) &&
        hasOnly(edge, ["degrees", "source"]) &&
        within(edge.degrees, 0, 90) &&
        oneOf(edgeSources, edge.source))) &&
    (value.speedMps === null || within(value.speedMps, 0, 70)) &&
    (value.hint === null || oneOf(hudHints, value.hint)) &&
    (score === null ||
      (isObject(score) &&
        hasOnly(score, ["value", "demo"]) &&
        within(score.value, 0, 100) &&
        typeof score.demo === "boolean")) &&
    within(value.confidence, 0, 1);
  return ok ? (value as unknown as HudFrame) : null;
}
