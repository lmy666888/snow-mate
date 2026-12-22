import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateNodeStreams } from "@snowmate/sensor-protocol";
import {
  BLOCK_SIZE,
  crc32,
  parseLog,
  qualityReport,
  stillReport,
  toMotionSample,
  toMotionSession,
} from "../src/index";

// Written by firmware/motion-pod/host/host_test.cpp with the firmware encoder.
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`fixtures/${name}`, import.meta.url)));
const near = (actual: number | null, expected: number, tolerance: number) =>
  assert.ok(
    actual !== null && Math.abs(actual - expected) <= tolerance,
    `${actual} is not within ${tolerance} of ${expected}`,
  );
/** Changes a block and repairs its checksum. */
function patch(
  log: Uint8Array,
  block: number,
  change: (view: DataView) => void,
) {
  const copy = log.slice(),
    view = new DataView(copy.buffer, block * BLOCK_SIZE, BLOCK_SIZE);
  change(view);
  view.setUint32(
    508,
    crc32(copy.subarray(block * BLOCK_SIZE, block * BLOCK_SIZE + 508)),
    true,
  );
  return copy;
}

test("normal log: header, SI units, rate, bias, noise and rotation", () => {
  const log = parseLog(fixture("normal.smb")),
    r = qualityReport(log);
  assert.equal(log.header.deviceId, "POD-TESTFIXTURE");
  assert.equal(log.header.placement, "board");
  assert.deepEqual(
    [log.header.nominalHz, log.header.accelFsrG, log.header.gyroFsrDps],
    [200, 16, 2000],
  );
  assert.equal(r.received, 2400);
  assert.equal(r.missing, 0);
  assert.equal(r.endedNormally, true);
  near(r.durationSeconds, 11.995, 1e-9);
  // One sample per 4980 us of MCU time, stamped 5000 us apart by the IMU.
  near(r.measuredHz, 1e6 / 4980, 1e-6);
  near(r.imuClockPpm, (5000 / 4980 - 1) * 1e6, 1e-3);
  near(r.jitterRmsUs, 0, 1e-6);
  near(r.still!.gravityMps2, 9.807, 0.01);
  near(r.still!.gyroDps.mean[0], (5 * 2000) / 32768, 0.01);
  // The device and the PC must agree on the same still window.
  for (let axis = 0; axis < 3; axis++) {
    const dps = 2000 / 32768;
    near(
      r.still!.gyroDps.mean[axis],
      log.header.calibration.gyroMean[axis] * dps,
      1e-5,
    );
    near(
      r.still!.gyroDps.std[axis],
      log.header.calibration.gyroStd[axis] * dps,
      1e-5,
    );
  }
  near(r.rotationDeg![2], 90.09, 0.05);
  near(r.rotationDeg![0], 0, 0.05);
  assert.deepEqual(r.temperatureC, { min: 23, max: 23 });
});

test("a power cut keeps every complete block and is reported", () => {
  const log = parseLog(fixture("truncated.smb")),
    r = qualityReport(log);
  assert.equal(r.received, 29 * 26);
  assert.equal(r.endedNormally, false);
  assert.equal(r.totals, null);
  assert.equal(r.damage.trailingBytes, 100);
  assert.deepEqual(r.damage.corruptBlocks, []);
});

test("a corrupt block is dropped and counted, not repaired", () => {
  const log = parseLog(fixture("crc-error.smb")),
    r = qualityReport(log);
  assert.deepEqual(r.damage.corruptBlocks, [10]);
  assert.equal(r.damage.missingBlocks, 1);
  assert.equal(r.missing, 26);
  assert.equal(r.received, 1000 - 26);
  assert.equal(r.largestGapSamples, 26);
  assert.equal(r.rotationDeg, null);
});

test("lost samples stay missing", () => {
  const log = parseLog(fixture("dropped.smb")),
    r = qualityReport(log);
  assert.equal(r.received, 987);
  assert.equal(r.missing, 13);
  assert.equal(r.largestGapSamples, 13);
  near(r.missingFraction, 0.013, 1e-12);
  assert.deepEqual(
    r.events.map((e) => [e.name, e.sequence, e.value]),
    [["fifo_gap", 613, 13]],
  );
  assert.ok(!log.sequence.includes(605));
  const i = log.sequence.indexOf(613);
  assert.equal(log.timestampUs[i] - log.timestampUs[i - 1], 14 * 5000);
});

test("the 32-bit timestamp wrap is undone", () => {
  const log = parseLog(fixture("wrap.smb"));
  assert.equal(log.count, 1000);
  assert.ok(log.timestampUs[999] > 2 ** 32);
  for (let i = 1; i < log.count; i++)
    assert.equal(log.timestampUs[i] - log.timestampUs[i - 1], 5000);
});

test("losses at the end of a recording are counted from the end record", () => {
  const bytes = fixture("crc-error.smb"),
    last = bytes.length / BLOCK_SIZE - 1,
    r = qualityReport(
      parseLog(patch(bytes, last, (v) => v.setUint32(44, 5, true))),
    );
  assert.equal(r.missing, 26 + 5);
});

test("protocol output is real_unverified for a sensor and never for a fixture", () => {
  const bytes = fixture("dropped.smb"),
    context = {
      ownerId: "local",
      startedAtUtc: "2026-12-22T10:00:00Z",
      stance: "Regular" as const,
    };
  assert.equal(toMotionSession(parseLog(bytes), context).origin, "synthetic");
  const log = parseLog(patch(bytes, 0, (v) => v.setUint8(41, 0))),
    session = toMotionSession(log, context),
    samples = Array.from({ length: log.count }, (_, i) =>
      toMotionSample(log, i),
    );
  assert.equal(session.origin, "real_unverified");
  assert.equal(session.protocolVersion, "2.0.0");
  assert.equal(session.simulation, undefined);
  assert.equal(session.nodes[0].frame, "sensor_xyz");
  assert.equal(session.nodes[0].calibration!.status, "unverified");
  assert.equal(session.nodes[0].quality.missingSamples, 13);
  assert.deepEqual(validateNodeStreams(session.nodes, samples), []);
  near(samples[0].acceleration.z, 9.8, 0.05);
  // 738 LSB of rotation, in rad/s.
  near(samples[500].angularVelocity.z, 0.788, 0.005);
  assert.throws(
    () => toMotionSession(log, { ...context, startedAtUtc: "yesterday" }),
    /valid time/,
  );
});

test("unreadable headers are refused instead of guessed", () => {
  const bytes = fixture("normal.smb");
  assert.throws(() => parseLog(new Uint8Array(0)), /Not a motion log/);
  assert.throws(() => parseLog(new Uint8Array(1024)), /Not a motion log/);
  const damaged = bytes.slice();
  damaged[60] ^= 1;
  assert.throws(() => parseLog(damaged), /header is damaged/);
  assert.throws(
    () => parseLog(patch(bytes, 0, (v) => v.setUint8(4, 2))),
    /version 2/,
  );
  assert.throws(
    () => parseLog(patch(bytes, 0, (v) => v.setUint8(41, 9))),
    /data source/,
  );
});

test("blocks from another recording or out of order are rejected", () => {
  const bytes = fixture("normal.smb"),
    foreign = parseLog(patch(bytes, 5, (v) => v.setUint32(8, 1, true)));
  assert.deepEqual(foreign.damage.corruptBlocks, [5]);
  const repeated = bytes.slice();
  repeated.copyWithin(6 * BLOCK_SIZE, 4 * BLOCK_SIZE, 5 * BLOCK_SIZE);
  const log = parseLog(repeated);
  assert.deepEqual(log.damage.corruptBlocks, [6]);
  assert.equal(log.count, 2400 - 26);
});

test("still report averages by minute and shows bias change", () => {
  const log = parseLog(fixture("normal.smb")),
    n = 200 * 180,
    long = {
      ...log,
      count: n,
      sequence: Uint32Array.from({ length: n }, (_, i) => i),
      timestampUs: Float64Array.from({ length: n }, (_, i) => i * 5000),
      temperature: new Int8Array(n),
      raw: new Int16Array(n * 6),
    };
  for (let i = 0; i < n; i++) {
    long.raw[i * 6 + 2] = 2048;
    long.raw[i * 6 + 3] = Math.floor(i / 12000) * 2;
  }
  const r = stillReport(long);
  assert.equal(r.minutes.length, 3);
  near(r.maxBiasChangeDps![0], (4 * 2000) / 32768, 1e-9);
  near(r.gravityMps2, 9.80665, 1e-9);
});
