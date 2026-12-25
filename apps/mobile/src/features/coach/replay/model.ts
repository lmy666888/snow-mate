import type { Look, RideDay, RunSegment } from "@snowmate/ride-track";
import type { HudAction, HudHint } from "@snowmate/hud-frame";
import { bestRun, runsOf, scoreColor } from "../day/model";
import type { MapRun, ToPage } from "./messages";
import demoTerrain from "../day/demoTerrain.json";
/** The only page a WebView may show is the bundled text. */
export const PAGE_URL = "about:blank";
export const mayOpen = (url: string) => url === PAGE_URL;
const round = (v: number, digits: number) => Number(v.toFixed(digits));
export function mapRun(run: RunSegment, best: boolean): MapRun {
  return {
    number: run.number,
    color: scoreColor(run.score.value),
    best,
    pieces: run.track.map((piece) =>
      piece.map((p) => [
        round(p.lon, 7),
        round(p.lat, 7),
        round((p.timestampUs - run.startUs) / 1e6, 2),
        round(p.altitudeM, 1),
        p.moving ? 1 : 0,
      ]),
    ),
    air: run.actions
      .filter((a) => a.action === "air")
      .map((a) => [
        round(Math.max(0, a.startUs - run.startUs) / 1e6, 2),
        round((a.endUs - run.startUs) / 1e6, 2),
      ]),
    trust: run.altitudeConfidence,
    falls: run.possibleFalls.flatMap((f) =>
      f.lat === null || f.lon === null
        ? []
        : [[round(f.lon, 7), round(f.lat, 7)] as [number, number]],
    ),
  };
}
/** The same text always gives the same number, so a recording keeps its land. */
export const seedOf = (id: string) =>
  [...id].reduce(
    (h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16_777_619) >>> 0,
    2_166_136_261,
  );
/** Times count from the start of a run: the page never learns the time of day.
 * Only the demo has an invented mountain. A recording gets one from its runs. */
export function loadMessage(
  day: RideDay,
  selected: number,
  reduced: boolean,
  look: Look = "sunset",
  id: string | null = null,
): ToPage {
  const best = bestRun(day);
  return {
    type: "load",
    terrain: id === null && day.origin === "synthetic" ? demoTerrain : null,
    seed: id === null ? 7 : seedOf(id),
    look,
    runs: runsOf(day).map((r) => mapRun(r, r === best)),
    selected,
    reduced,
  };
}
/** Metres per second at a moment of a run, or null while the signal was lost. */
export function speedAt(run: RunSegment, seconds: number): number | null {
  const at = run.startUs + seconds * 1e6,
    piece = run.track.find(
      (p) => p.length && p[0]!.timestampUs <= at && p.at(-1)!.timestampUs >= at,
    );
  return piece?.find((p) => p.timestampUs >= at)?.speedMps ?? null;
}
export const LOOKS: { look: Look; label: string }[] = [
  { look: "dawn", label: "Early morning" },
  { look: "sunset", label: "Sunset" },
  { look: "night", label: "Night ride" },
];
export const HUD_ACTIONS: Record<HudAction, string> = {
  left_turn: "Left turn",
  right_turn: "Right turn",
  straight_glide: "Straight glide",
  air: "In the air",
  stationary: "Standing",
  unknown: "No signal",
};
export const HUD_HINTS: Record<HudHint, string> = {
  keep_flow: "Nice flow, keep it going",
  even_rhythm: "Try an even rhythm",
  start_turn: "Start the next turn",
  slow_down: "Slow down for the end",
};
