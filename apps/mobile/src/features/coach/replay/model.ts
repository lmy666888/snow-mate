import type { RideDay, RunSegment } from "@snowmate/ride-track";
import type { HudAction, HudHint } from "@snowmate/hud-frame";
import { bestRun, runsOf, scoreColor } from "../day/model";
import type { MapRun, ToPage } from "./messages";
import terrain from "../day/demoTerrain.json";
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
      ]),
    ),
    falls: run.possibleFalls.flatMap((f) =>
      f.lat === null || f.lon === null
        ? []
        : [[round(f.lon, 7), round(f.lat, 7)] as [number, number]],
    ),
  };
}
/** Times count from the start of a run: the page never learns the time of day. */
export function loadMessage(
  day: RideDay,
  selected: number,
  reduced: boolean,
): ToPage {
  const best = bestRun(day);
  return {
    type: "load",
    terrain,
    runs: runsOf(day).map((r) => mapRun(r, r === best)),
    selected,
    reduced,
  };
}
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
