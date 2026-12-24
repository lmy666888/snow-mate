/** Writes the demo day the app shows: generated sensor data, analysed by the
 * same code that will read a phone. `--check` fails when the file is out of date. */
import { readFileSync, writeFileSync } from "node:fs";
import { analyseDay, type RideDay } from "../packages/ride-track/src/index";
import { DEMO_DAY, generateDay } from "../packages/ride-track/src/synthetic";
const file = new URL(
  "../apps/mobile/src/features/coach/day/demoDay.json",
  import.meta.url,
);
const day = analyseDay(generateDay(DEMO_DAY, 1).input);
const digits: Record<string, number> = {
  lat: 6,
  lon: 6,
  rhythm: 3,
  balance: 3,
  flow: 3,
  confidence: 2,
};
/** Totals come from every point; only the drawn line is thinned out. */
const thin: RideDay = {
  ...day,
  segments: day.segments.map((s) => ({
    ...s,
    track: s.track.map((piece) =>
      piece.filter(
        (_, i) =>
          i % (s.kind === "run" ? 2 : 8) === 0 || i === piece.length - 1,
      ),
    ),
  })),
};
const text =
  JSON.stringify(thin, (key, value: unknown) =>
    typeof value === "number" && !Number.isInteger(value)
      ? Number(value.toFixed(digits[key] ?? 1))
      : value,
  ) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== text) {
    console.error("demoDay.json is out of date. Run `pnpm ride-day`.");
    process.exit(1);
  }
  console.log("PASS: the demo day matches the analysis.");
} else {
  writeFileSync(file, text);
  console.log(`Wrote ${Math.round(text.length / 1024)} kB.`);
}
