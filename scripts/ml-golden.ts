/** Writes what the TypeScript code reads and exports, for the Python tests to
 * match exactly. `--check` fails when the committed files are out of date. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  accelerationAt,
  angularVelocityAt,
  parseLog,
} from "../tools/motion-log/src/parse";
import {
  exportForTraining,
  RIDE_DATASET_VERSION,
  rideActions,
} from "../packages/ride-dataset/src/index";
import { sampleRide } from "../packages/ride-dataset/tests/synthetic";

const fixtures = new URL(
    "../tools/motion-log/tests/fixtures/",
    import.meta.url,
  ),
  golden = new URL("../ml/tests/golden/", import.meta.url);
/** SHA-256 of the little-endian bytes. */
const digest = (a: ArrayBufferView) =>
  createHash("sha256")
    .update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
    .digest("hex");

const logs = Object.fromEntries(
  readdirSync(fixtures)
    .filter((f) => f.endsWith(".smb"))
    .sort()
    .map((name) => {
      const log = parseLog(
          new Uint8Array(readFileSync(new URL(name, fixtures))),
        ),
        rows = Array.from({ length: log.count }, (_, i) => i);
      return [
        name,
        {
          header: log.header,
          count: log.count,
          anchors: log.anchors,
          events: log.events,
          totals: log.totals,
          damage: log.damage,
          sha256: {
            sequence: digest(log.sequence),
            timestampUs: digest(log.timestampUs),
            raw: digest(log.raw),
            temperature: digest(log.temperature),
            acceleration: digest(
              Float64Array.from(rows.flatMap((i) => accelerationAt(log, i))),
            ),
            angularVelocity: digest(
              Float64Array.from(rows.flatMap((i) => angularVelocityAt(log, i))),
            ),
          },
        },
      ];
    }),
);
// Without the schema marker: the security scan refuses real training files.
const training = {
  version: RIDE_DATASET_VERSION,
  actions: rideActions,
  ride: exportForTraining([sampleRide()]).rides[0],
};
for (const [name, value] of Object.entries({
  "logs.json": logs,
  "training.json": training,
})) {
  const file = new URL(name, golden),
    text = JSON.stringify(value, null, 1) + "\n";
  if (!process.argv.includes("--check")) writeFileSync(file, text);
  else if (readFileSync(file, "utf8") !== text) {
    console.error(`${name} is out of date. Run: pnpm ml:golden`);
    process.exit(1);
  }
}
console.log("ml golden files match the TypeScript code");
