/** Cuts the sample's 15 seconds out of the demo day. Runs in Node when the page is built. */
import { readFileSync } from "node:fs";
import { localMap, type RideDay } from "@snowmate/ride-track";
import type { ClipData } from "./types";
const read = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../apps/mobile/src/features/coach/day/${name}`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
/** Run 3 of the demo day: turns to both sides and one measured jump. */
export const CLIP = { run: 3, from: 221, seconds: 15 };
export function clipData(): ClipData {
  const day = read("demoDay.json") as RideDay;
  // Only the generated day may ever be packed into this page.
  if (day.origin !== "synthetic") throw new Error("not the demo day");
  const runs = day.segments.filter((s) => s.kind === "run"),
    run = runs.find((r) => r.number === CLIP.run)!,
    at = (us: number) => (us - run.startUs) / 1e6 - CLIP.from,
    all = run.track.flat(),
    middle = all.find((p) => at(p.timestampUs) >= CLIP.seconds / 2)!,
    map = localMap(middle.lat, middle.lon),
    xz = (lat: number, lon: number): [number, number] => {
      const [x, y] = map.toXY(lat, lon);
      return [Number(x.toFixed(2)), Number((-y).toFixed(2))];
    },
    { lat, lon, cellM, size, heights } = read("demoTerrain.json"),
    [west, south] = xz(lat, lon);
  return {
    seconds: CLIP.seconds,
    baseM: middle.altitudeM,
    lat: middle.lat,
    lon: middle.lon,
    track: all.map((p) => [
      ...xz(p.lat, p.lon),
      Number((p.altitudeM - middle.altitudeM).toFixed(1)),
      Number(at(p.timestampUs).toFixed(2)),
    ]),
    air: run.actions
      .filter((a) => a.action === "air")
      .map((a) => [at(a.startUs), at(a.endUs)]),
    others: runs
      .filter((r) => r !== run)
      .flatMap((r) => r.track.map((p) => p.map((q) => xz(q.lat, q.lon)))),
    hills: { west, south, cellM, size, heights },
  };
}
