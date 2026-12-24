import assert from "node:assert/strict";
import { test } from "node:test";
import { analyseDay, type RunSegment } from "@snowmate/ride-track";
import { generateDay } from "../../ride-track/src/synthetic";
import { HUD_FRAME_VERSION, readHudFrame, replayFrames } from "../src/index";
const run = analyseDay(
  generateDay(
    [
      { kind: "still", seconds: 30 },
      { kind: "lift", route: "larch" },
      { kind: "still", seconds: 30 },
      {
        kind: "run",
        route: "larch",
        speed: 8,
        gap: [0.5, 30],
        rest: { at: 0.3, seconds: 60 },
        jumpAt: 0.7,
      },
      { kind: "still", seconds: 60 },
    ],
    3,
  ).input,
).segments.find((s): s is RunSegment => s.kind === "run")!;
const frameAt = replayFrames(run, "synthetic");
const all = Array.from(
  { length: Math.floor((run.endUs - run.startUs) / 100_000) },
  (_, i) => frameAt(run.startUs + i * 100_000),
);
test("every frame of a replay is valid and survives JSON", () => {
  assert.ok(all.length > 3000);
  for (const frame of all) {
    assert.deepEqual(readHudFrame(JSON.parse(JSON.stringify(frame))), frame);
    assert.equal(frame.version, HUD_FRAME_VERSION);
    assert.equal(frame.origin, "synthetic");
  }
});
test("frames show turns to both sides, the stop and the jump", () => {
  const seen = new Set(all.map((f) => f.action));
  for (const action of [
    "left_turn",
    "right_turn",
    "stationary",
    "air",
    "unknown",
  ] as const)
    assert.ok(seen.has(action), action);
  const rest = all.filter((f) => f.action === "stationary");
  assert.ok(rest.every((f) => f.speedMps === 0 && f.hint === null));
  const edges = all.flatMap((f) => (f.edge ? [f.edge.degrees] : []));
  assert.ok(Math.max(...edges) > 15);
  assert.ok(all.every((f) => f.edge?.source !== "board_sensor"));
});
test("a lost signal gives an empty frame instead of a guess", () => {
  const [gap] = run.gaps;
  const frame = frameAt((gap!.startUs + gap!.endUs) / 2);
  assert.equal(frame.action, "unknown");
  assert.equal(frame.speedMps, null);
  assert.equal(frame.edge, null);
  assert.equal(frame.confidence, 0);
});
test("times outside the run are held at its ends", () => {
  assert.equal(frameAt(-5).timestampUs, run.startUs);
  assert.equal(frameAt(1e15).timestampUs, run.endUs);
  assert.equal(all.at(-1)!.hint, "slow_down");
});
test("broken frames and other major versions are rejected", () => {
  const good = all[200]!;
  assert.ok(readHudFrame({ ...good, version: "1.4.2" }));
  for (const bad of [
    null,
    [],
    "frame",
    {},
    { ...good, version: "2.0.0" },
    { ...good, use: "live" },
    { ...good, extra: 1 },
    { ...good, timestampUs: 1.5 },
    { ...good, timestampUs: -1 },
    { ...good, action: "backflip" },
    { ...good, speedMps: NaN },
    { ...good, speedMps: -1 },
    { ...good, edge: { degrees: 95, source: "board_sensor" } },
    { ...good, edge: { degrees: 20 } },
    { ...good, hint: "go faster" },
    { ...good, score: { value: 101, demo: true } },
    { ...good, confidence: 1.2 },
  ])
    assert.equal(readHudFrame(bad), null, JSON.stringify(bad));
});
