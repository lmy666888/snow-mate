import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { analyseDay } from "@snowmate/ride-track";
import { DEMO_DAY, generateDay } from "../../ride-track/src/synthetic";
import { analyseRecording, summarise } from "../src/index";
import { writeSyntheticDay } from "../src/synthetic";
import { join, read } from "./build";
const run = (job: string, file: string, limit: string[] = []) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        ...limit,
        "--import",
        "tsx",
        fileURLToPath(new URL("day.ts", import.meta.url)),
        job,
        file,
      ],
      { encoding: "utf8" },
    ),
  );
test("eight hours at 100 Hz need little memory and time", (t) => {
  const folder = mkdtempSync(path(tmpdir(), "snowmate-day-"));
  try {
    const file = path(folder, "day.snowride"),
      truth = run("write", file),
      // Far less than the file: it can never be held as a whole.
      day = run("read", file, ["--max-old-space-size=96"]);
    t.diagnostic(JSON.stringify(day));
    assert.ok(day.hours > 7.5 && day.megabytes > 80, "a whole day");
    assert.ok(Math.abs(day.hz - 100) < 1);
    assert.ok(day.lostS < 1);
    assert.equal(day.runs, truth.runs);
    assert.ok(Math.abs(day.distanceM / truth.distanceM - 1) < 0.03);
    // Curves for the whole day: small to save and quick to draw again.
    assert.ok(Math.abs(day.seconds / 3600 / day.hours - 1) < 0.01);
    assert.ok(day.savedMB < 4 && day.viewMs < 100, "curves");
    assert.ok(day.readS < 30 && day.analyseS < 15, "time");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
const steps = DEMO_DAY.slice(0, 12);
function recorded(dead: [number, number][] = []) {
  const parts: Uint8Array[] = [];
  writeSyntheticDay(steps, 3, (b) => parts.push(b), dead);
  return read(join(parts))!;
}
test("a recording gives the same day as the sensors themselves", () => {
  const direct = analyseDay(generateDay(steps, 3).input),
    day = analyseRecording(recorded());
  assert.equal(day.origin, "synthetic");
  assert.deepEqual(
    day.segments.map((s) => s.kind),
    direct.segments.map((s) => s.kind),
  );
  assert.ok(Math.abs(day.distanceM / direct.distanceM - 1) < 0.005);
  assert.ok(Math.abs(day.dropM / direct.dropM - 1) < 0.01);
});
test("a run cut by a dead app becomes two, and nothing joins them", () => {
  const whole = analyseRecording(recorded()),
    run = whole.segments.find((s) => s.kind === "run")!,
    middle = Math.round((run.startUs + run.endUs) / 2e6),
    dead: [number, number] = [middle - 40, middle + 40],
    recording = recorded([dead]),
    day = analyseRecording(recording),
    runs = day.segments.filter((s) => s.kind === "run");
  assert.equal(recording.interruptions.length, 1);
  assert.equal(
    runs.length,
    whole.segments.filter((s) => s.kind === "run").length + 1,
  );
  assert.deepEqual(
    runs.map((r) => r.number),
    runs.map((_, i) => i + 1),
  );
  for (const s of day.segments) {
    assert.ok(s.endUs <= dead[0] * 1e6 || s.startUs >= dead[1] * 1e6);
    for (const piece of s.track)
      piece.forEach((p, i) =>
        assert.ok(!i || p.timestampUs - piece[i - 1]!.timestampUs <= 5e6),
      );
  }
  assert.ok(day.distanceM < whole.distanceM);
});
test("the saved summary is small, broken at gaps and holds no raw data", () => {
  const recording = recorded([[1500, 1700]]),
    summary = summarise(recording),
    text = JSON.stringify(summary);
  assert.ok(text.length < 1_500_000, `${text.length} bytes`);
  assert.deepEqual(Object.keys(summary).sort(), [
    "check",
    "curves",
    "day",
    "trace",
    "version",
  ]);
  assert.ok(!("input" in summary.check));
  assert.ok(summary.trace.length >= 2);
  assert.ok(summary.trace.flat().length < 3000);
  for (const piece of summary.trace)
    assert.ok(piece[0]![0] >= 1700 || piece.at(-1)![0] <= 1500);
  const heights = summary.trace.flat().map((p) => p[3]!);
  assert.ok(Math.min(...heights) > 1350 && Math.max(...heights) < 1950);
});
