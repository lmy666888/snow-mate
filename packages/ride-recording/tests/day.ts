/** Child process of day.test.ts: `write` makes an eight-hour recording, `read`
 * analyses it the way the app does and prints what that took. */
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { DEMO_DAY } from "../../ride-track/src/synthetic";
import { analyseRecording, recordingReader } from "../src/index";
import { writeSyntheticDay } from "../src/synthetic";
const [, , job, file] = process.argv as string[];
if (job === "write") {
  const out = openSync(file!, "w");
  const { truth } = writeSyntheticDay(
    [...DEMO_DAY, ...DEMO_DAY, { kind: "still", seconds: 1800 }],
    7,
    (bytes) => writeSync(out, bytes),
  );
  closeSync(out);
  console.log(
    JSON.stringify({ runs: truth.runs.length, distanceM: truth.distanceM }),
  );
} else {
  const from = openSync(file!, "r"),
    reader = recordingReader(),
    began = performance.now();
  let bytes = 0;
  for (;;) {
    const block = new Uint8Array(1 << 18),
      n = readSync(from, block);
    if (!n) break;
    bytes += n;
    reader.push(block.subarray(0, n));
  }
  const recording = reader.finish()!,
    read = performance.now(),
    day = analyseRecording(recording),
    done = performance.now();
  console.log(
    JSON.stringify({
      megabytes: bytes / 1e6,
      hours: recording.durationUs / 3.6e9,
      hz: recording.streams.acceleration.hz,
      lostS: recording.streams.acceleration.lostS,
      runs: day.segments.filter((s) => s.kind === "run").length,
      distanceM: day.distanceM,
      readS: (read - began) / 1000,
      analyseS: (done - read) / 1000,
      peakMB: process.resourceUsage().maxRSS / 1024,
    }),
  );
}
