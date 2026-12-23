import assert from "node:assert/strict";
import test from "node:test";
import {
  findTripleKnocks,
  fitClock,
  pairKnocks,
  toReferenceUs,
  toTargetUs,
} from "../src/index";
import { syntheticRun } from "./synthetic";

const FRAME = 1e6 / 30;
/** Marking the frame that shows contact, or the nearest one. */
const marking = { "first frame": Math.ceil, "nearest frame": Math.round };

test("2 s offset and 1% drift align within one 30 fps frame over the whole run", () => {
  let worst = 0;
  for (const rate of [1.01, 0.99])
    for (const [how, round] of Object.entries(marking))
      for (let seed = 1; seed <= 150; seed++) {
        const run = syntheticRun(seed, { rate, offsetUs: 7_000_000 }),
          // The camera started 2 s after the pod.
          toVideo = (t: number) => (t - 2) * 1e6,
          found = findTripleKnocks(run.stream);
        assert.equal(found.length, 2, `seed ${seed}: ${found.length} groups`);
        const frames = run.knocks.map((t) => round(toVideo(t) / FRAME) * FRAME),
          fit = fitClock([
            ...pairKnocks("start", found[0].timesUs, frames.slice(0, 3)),
            ...pairKnocks("end", found[1].timesUs, frames.slice(3)),
          ]);
        assert.equal(fit.status, "offset_and_drift");
        assert.ok(fit.residualsMeaningful);
        assert.deepEqual(fit.warnings, []);
        assert.ok(Math.abs(fit.driftPpm! - (1 / rate - 1) * 1e6) < 1000);
        for (let t = 2; t <= 60; t += 0.5) {
          const error = toTargetUs(fit, run.toNodeUs(t))! - toVideo(t);
          worst = Math.max(worst, Math.abs(error));
          assert.ok(
            Math.abs(error) <= FRAME,
            `${how}, seed ${seed}, ${t} s: ${error} us`,
          );
        }
      }
  console.log(`worst error ${(worst / 1000).toFixed(1)} ms, frame 33.3 ms`);
});
test("the same method aligns a second node to the first", () => {
  const a = syntheticRun(5, { offsetUs: 1_000_000 }),
    b = syntheticRun(5, { offsetUs: 90_000_000, rate: 1.01 }),
    [a1, a2] = findTripleKnocks(a.stream),
    [b1, b2] = findTripleKnocks(b.stream),
    fit = fitClock([
      ...pairKnocks("start", a1.timesUs, b1.timesUs),
      ...pairKnocks("end", a2.timesUs, b2.timesUs),
    ]);
  assert.ok(Math.abs(fit.driftPpm! - 10_000) < 300);
  for (let t = 0; t <= 60; t++) {
    assert.ok(
      Math.abs(toTargetUs(fit, a.toNodeUs(t))! - b.toNodeUs(t)) < 10_000,
    );
    assert.ok(
      Math.abs(toReferenceUs(fit, b.toNodeUs(t))! - a.toNodeUs(t)) < 10_000,
    );
  }
});
test("one event gives an offset, no drift, and a warning", () => {
  const fit = fitClock(
    pairKnocks("start", [5e6, 5.5e6, 6e6], [3e6, 3.51e6, 4e6]),
  );
  assert.equal(fit.status, "offset_only");
  assert.equal(fit.rate, 1);
  assert.equal(fit.driftPpm, null);
  assert.ok(fit.warnings.includes("single_event"));
  // What that hides: 1% drift is 0.5 s after 50 s.
  const run = (t: number) => t * 1.01,
    one = fitClock(pairKnocks("start", [run(5e6)], [5e6]));
  assert.ok(Math.abs(toTargetUs(one, run(55e6))! - 55e6) > 400_000);
});
test("one mark per event has zero residuals, which are flagged as empty", () => {
  const fit = fitClock([
    ...pairKnocks("start", [5e6], [3e6]),
    ...pairKnocks("end", [55e6], [53.2e6]),
  ]);
  assert.deepEqual(fit.residualsUs, [0, 0]);
  assert.equal(fit.residualsMeaningful, false);
  assert.ok(fit.warnings.includes("residuals_not_meaningful"));
});
test("a wrong mark, or slow-motion video, is reported", () => {
  const start = pairKnocks("start", [5e6, 5.5e6, 6e6], [3e6, 3.5e6, 4.2e6]),
    end = pairKnocks("end", [55e6, 55.5e6, 56e6], [53e6, 53.5e6, 54e6]);
  assert.ok(fitClock([...start, ...end]).warnings.includes("large_residual"));
  const slow = [...start, ...end].map((p) => ({
    ...p,
    targetUs: p.targetUs * 8,
  }));
  assert.ok(fitClock(slow).warnings.includes("implausible_drift"));
});
test("unaligned clocks give no time at all", () => {
  const none = fitClock([]);
  assert.equal(toTargetUs(none, 1e6), null);
  assert.equal(toReferenceUs(none, 1e6), null);
});
test("riding, single impacts, two or four knocks are not candidates", () => {
  const none = { knocks: [] as number[] };
  assert.deepEqual(findTripleKnocks(syntheticRun(1, none).stream), []);
  assert.deepEqual(
    findTripleKnocks(syntheticRun(2, { ...none, chatter: 40 }).stream),
    [],
  );
  for (const knocks of [
    [5, 5.5],
    [4.5, 5, 5.5, 6],
    [5, 5.5, 7.5],
  ])
    assert.deepEqual(findTripleKnocks(syntheticRun(3, { knocks }).stream), []);
});
test("knocks next to lost samples are not offered", () => {
  const { stream } = syntheticRun(4, { knocks: [5, 5.5, 6] });
  assert.equal(findTripleKnocks(stream).length, 1);
  const sequence = Array.from(stream.sequence, (s) => (s > 1050 ? s + 20 : s));
  assert.deepEqual(findTripleKnocks({ ...stream, sequence }), []);
  assert.deepEqual(findTripleKnocks({ ...stream, count: 0 }), []);
});
