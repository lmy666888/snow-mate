/** Writes the demo day and its invented mountain for the app: generated sensor data, analysed by the
 * same code that will read a phone. `--check` fails when the file is out of date. */
import { readFileSync, writeFileSync } from "node:fs";
import { analyseDay, compactDay } from "../packages/ride-track/src/index";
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
const text = compactDay(day) + "\n";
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
