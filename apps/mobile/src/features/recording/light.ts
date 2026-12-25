import { lookFor, type Look, type RunSegment } from "@snowmate/ride-track";
import { startOf } from "./model";
/** Before this a clock was never set, or the start of the file is damaged. */
const SENSIBLE_MS = Date.UTC(2020, 0, 1);
/**
 * The light that fits a recorded run. The sun over the place of the ride decides.
 * If the place or the real time is missing, what the phone's clock showed does.
 * The time to show is always that of the phone where the ride was, wherever and
 * whenever the replay is opened.
 */
export function lightOf(
  id: string,
  run: RunSegment,
  startedAtMs: number,
  language: string,
): { look: Look; time: string | null } {
  const place = run.track[0]?.[0] ?? null,
    began = startOf(id),
    shown = began && new Date(began.getTime() + run.startUs / 1000);
  return {
    look:
      lookFor({
        epochMs:
          startedAtMs > SENSIBLE_MS ? startedAtMs + run.startUs / 1000 : null,
        place,
        phoneMinutes: shown && shown.getHours() * 60 + shown.getMinutes(),
      }) ?? "sunset",
    time:
      shown?.toLocaleTimeString(language, {
        hour: "2-digit",
        minute: "2-digit",
      }) ?? null,
  };
}
