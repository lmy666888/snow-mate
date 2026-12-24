/** Writes the demo day and its invented mountain for the app: generated sensor data, analysed by the
 * same code that will read a phone. `--check` fails when the file is out of date. */
import { readFileSync, writeFileSync } from "node:fs";
import { analyseDay, type RideDay } from "../packages/ride-track/src/index";
import {
  DEMO_DAY,
  generateDay,
  generateTerrain,
} from "../packages/ride-track/src/synthetic";
const folder = new URL(
  "../apps/mobile/src/features/coach/day/",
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
          // The replay needs every second of a run.
          s.kind === "run" || i % 8 === 0 || i === piece.length - 1,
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
const files = {
  "demoDay.json": text,
  "demoTerrain.json": JSON.stringify(generateTerrain()) + "\n",
};
for (const [name, content] of Object.entries(files)) {
  const file = new URL(name, folder);
  if (!process.argv.includes("--check")) {
    writeFileSync(file, content);
    console.log(`Wrote ${name}, ${Math.round(content.length / 1024)} kB.`);
  } else if (readFileSync(file, "utf8") !== content) {
    console.error(`${name} is out of date. Run \`pnpm ride-day\`.`);
    process.exit(1);
  } else console.log(`PASS: ${name} matches the generator.`);
}
