import { localMap, type RunSegment } from "@snowmate/ride-track";
import type { DataOrigin } from "@snowmate/sensor-protocol";
import {
  HUD_FRAME_VERSION,
  type HudAction,
  type HudFrame,
  type HudHint,
} from "./frame";
const G = 9.80665;
interface Moment {
  timestampUs: number;
  speedMps: number;
  /** Turning rate in rad/s, positive to the left. */
  turn: number;
}
/** Prepares one run and returns the frame for any moment of it. */
export function replayFrames(run: RunSegment, origin: DataOrigin) {
  const pieces = run.track.map(moments);
  const turns = pieces.flatMap(turnLengths);
  return (timestampUs: number): HudFrame => {
    const time = Math.round(
        Math.min(run.endUs, Math.max(run.startUs, timestampUs)),
      ),
      piece = pieces.find(
        (p) =>
          p.length > 1 &&
          p[0]!.timestampUs <= time &&
          p.at(-1)!.timestampUs >= time,
      ),
      now = piece && blend(piece, time),
      action = now ? actionAt(run, time, now) : "unknown";
    return {
      version: HUD_FRAME_VERSION,
      origin,
      use: "replay",
      timestampUs: time,
      action,
      // Leaning into a turn balances its pull. A board sensor would measure this.
      edge:
        now && (action === "left_turn" || action === "right_turn")
          ? {
              degrees: Math.round(
                Math.min(
                  75,
                  (Math.atan((now.speedMps * Math.abs(now.turn)) / G) * 180) /
                    Math.PI,
                ),
              ),
              source: "track_estimate",
            }
          : null,
      speedMps: now
        ? action === "stationary"
          ? 0
          : Math.round(now.speedMps * 10) / 10
        : null,
      hint: now ? hintAt(run, time, action, turns) : null,
      score:
        run.score.value === null
          ? null
          : { value: run.score.value, demo: run.score.demo },
      confidence: now ? run.confidence : 0,
    };
  };
}
function moments(piece: RunSegment["track"][number]): Moment[] {
  if (piece.length < 3) return [];
  const map = localMap(piece[0]!.lat, piece[0]!.lon),
    at = piece.map((p) => map.toXY(p.lat, p.lon)),
    heading = at.map((_, i) => {
      const a = at[Math.max(0, i - 1)]!,
        b = at[Math.min(at.length - 1, i + 1)]!;
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    });
  return piece.map((p, i) => {
    const a = Math.max(0, i - 1),
      b = Math.min(piece.length - 1, i + 1),
      change = heading[b]! - heading[a]!,
      seconds = (piece[b]!.timestampUs - piece[a]!.timestampUs) / 1e6;
    return {
      timestampUs: p.timestampUs,
      speedMps: p.speedMps,
      turn: Math.atan2(Math.sin(change), Math.cos(change)) / seconds,
    };
  });
}
function blend(piece: Moment[], time: number): Moment {
  const i = Math.max(
      1,
      piece.findIndex((m) => m.timestampUs >= time),
    ),
    a = piece[i - 1]!,
    b = piece[i]!,
    f = (time - a.timestampUs) / (b.timestampUs - a.timestampUs),
    mix = (x: number, y: number) => x + (y - x) * f;
  return {
    timestampUs: time,
    speedMps: mix(a.speedMps, b.speedMps),
    turn: mix(a.turn, b.turn),
  };
}
function actionAt(run: RunSegment, time: number, now: Moment): HudAction {
  const here = run.actions.filter((a) => a.startUs <= time && a.endUs >= time);
  for (const action of ["stationary", "air", "straight_glide"] as const)
    if (here.some((a) => a.action === action)) return action;
  return Math.abs(now.turn) < 0.08
    ? "straight_glide"
    : now.turn > 0
      ? "left_turn"
      : "right_turn";
}
function turnLengths(piece: Moment[]) {
  const out: { endUs: number; seconds: number }[] = [];
  let start = piece[0];
  piece.forEach((m, i) => {
    const last = piece[i - 1];
    if (!last || !start || Math.sign(m.turn) === Math.sign(last.turn)) return;
    out.push({
      endUs: m.timestampUs,
      seconds: (m.timestampUs - start.timestampUs) / 1e6,
    });
    start = m;
  });
  return out;
}
/** Demo rules. None of them ever asks for more speed. */
function hintAt(
  run: RunSegment,
  time: number,
  action: HudAction,
  turns: { endUs: number; seconds: number }[],
): HudHint | null {
  if (action === "stationary" || action === "air") return null;
  if (run.endUs - time < 10e6) return "slow_down";
  if (action === "straight_glide") return "start_turn";
  const last = turns.filter((t) => t.endUs <= time).slice(-6),
    mean = last.reduce((s, t) => s + t.seconds, 0) / (last.length || 1),
    spread = Math.sqrt(
      last.reduce((s, t) => s + (t.seconds - mean) ** 2, 0) /
        (last.length || 1),
    );
  return last.length >= 4 && spread / mean > 0.35 ? "even_rhythm" : "keep_flow";
}
