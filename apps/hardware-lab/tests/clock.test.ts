import { test } from "node:test";
import assert from "node:assert/strict";
import { Pipeline } from "../src/engine";
import { G, packet, random } from "./motion-fixture";

const still = (sequence: number, seconds: number) =>
  packet(sequence, seconds, [0, 0, G], [0, 0, 0]);

test("constant clock error never accumulates into rejections", () => {
  for (const scale of [1.001, 0.999, 1.01, 0.99]) {
    const p = new Pipeline(100, "test");
    for (let i = 0; i < 6000; i++) p.accept(still(i, (i / 100) * scale));
    assert.equal(p.rejected, 0, `scale ${scale}`);
    assert.equal(p.received, 6000);
    assert.equal(p.missing, 0);
    const t = p.timing;
    assert.ok(Math.abs(t.clockDeviationPpm! - (scale - 1) * 1e6) < 1);
    assert.ok(Math.abs(t.measuredHz! - 100 / scale) < 1e-3);
    assert.ok(t.jitterRmsUs! < 1);
  }
});
test("±4 ms jitter is accepted and measured", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = random(seed),
      p = new Pipeline(100, "test");
    for (let i = 0; i < 300; i++)
      p.accept(still(i, 1 + i / 100 + (r() - 0.5) * 0.008));
    assert.equal(p.rejected, 0);
    // Uniform ±4 ms has a standard deviation of 2.31 ms.
    assert.ok(Math.abs(p.timing.jitterRmsUs! - 2309) < 300);
    assert.ok(Math.abs(p.timing.clockDeviationPpm!) < 1000);
    assert.ok(p.timing.maxIntervalErrorUs <= 8000);
  }
});
test("duplicates, reordering and severe timing errors are still rejected", () => {
  const p = new Pipeline(100, "test");
  let bad = 0;
  for (let i = 0; i < 1000; i++) {
    assert.ok(p.accept(still(i, (i / 100) * 1.01)));
    if (i < 10) continue;
    for (const wrong of [
      still(i, (i / 100) * 1.01), // duplicate
      still(i - 3, ((i - 3) / 100) * 1.01), // late arrival
      still(i + 1, (i / 100) * 1.01), // time does not advance
      still(i + 1, ((i - 1) / 100) * 1.01), // time runs backwards
      still(i + 1, i / 100 + 5), // clock jump
    ]) {
      assert.equal(p.accept(wrong), false);
      bad++;
    }
  }
  assert.equal(p.rejected, bad);
  assert.equal(p.received, 1000);
  assert.equal(p.missing, 0);
});
test("missing samples are counted exactly with clock error, jitter and long gaps", () => {
  const r = random(7),
    p = new Pipeline(100, "test");
  let sent = 0,
    last = 0;
  for (let i = 0; i < 6000; i++) {
    const inOutage = i >= 2000 && i < 3500;
    if (inOutage || r() < 0.2) continue;
    p.accept(still(i, 1 + (i / 100) * 1.01 + (r() - 0.5) * 0.008));
    sent++;
    last = i;
  }
  assert.equal(p.rejected, 0);
  assert.equal(p.received, sent);
  assert.equal(p.missing, last + 1 - sent);
  assert.ok(Math.abs(p.timing.clockDeviationPpm! - 10000) < 50);
});
test("timing metrics are unknown until enough samples arrive", () => {
  const p = new Pipeline(100, "test");
  p.accept(still(0, 0));
  assert.equal(p.timing.measuredHz, null);
  assert.equal(p.timing.jitterRmsUs, null);
  assert.equal(p.timing.clockDeviationPpm, null);
});
