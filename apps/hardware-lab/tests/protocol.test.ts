import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SENSOR_PROTOCOL_VERSION,
  nodePlacements,
  validateNodeStreams,
  type MotionSample,
  type SensorNode,
} from "@snowmate/sensor-protocol";
import {
  fromProtocolSample,
  toProtocolSample,
  toProtocolSession,
} from "../src/protocol-adapter";
import { LabSession, exportCSV, validatePacket } from "../src/engine";

const config = { hz: 100, seed: 3, noise: 0.05, drift: 0, loss: 0 } as const;
function recording() {
  const s = new LabSession(config, "test", "Goofy");
  s.recording = true;
  s.start();
  for (let i = 0; i < 300; i++) s.tick();
  s.finish();
  return s.session;
}
const node = (
  deviceId: string,
  placement: SensorNode["placement"],
): SensorNode => ({
  deviceId,
  placement,
  frame: placement === "board" ? "board_xyz" : "sensor_xyz",
  nominalHz: 100,
  clock: { source: "monotonic", offsetUs: 0, driftPpm: 0, uncertaintyUs: null },
  calibration: null,
  quality: {
    expectedSamples: 0,
    receivedSamples: 0,
    missingSamples: 0,
    rejectedSamples: 0,
    measuredHz: null,
    jitterRmsUs: null,
  },
});
const sample = (
  deviceId: string,
  sequence: number,
  timestampUs: number,
): MotionSample => ({
  deviceId,
  sequence,
  timestampUs,
  acceleration: { x: 0, y: 0, z: 9.80665 },
  angularVelocity: { x: 0, y: 0, z: 0 },
});

test("lab packets use schema 0.2 and integer microseconds", () => {
  const s = recording(),
    p = s.packets[1];
  assert.equal(s.schema, "snowmate.lab-session/0.2");
  assert.equal(p.schema, "snowmate.lab/0.2");
  assert.equal(p.timestampUs, 10000);
  assert.ok(!("timestampMs" in p));
  assert.equal(validatePacket({ ...p, timestampUs: 10000.5 }), false);
  assert.equal(validatePacket({ ...p, schema: "snowmate.lab/0.1" }), false);
  const [header, first] = exportCSV(s).split("\n");
  assert.ok(header.includes("timestampUs") && !header.includes("timestampMs"));
  assert.equal(header.split(",").length, first.split(",").length);
});
test("adapter converts packets to protocol samples without changing values", () => {
  const p = recording().packets[42],
    s = toProtocolSample(p);
  assert.deepEqual(s, {
    deviceId: p.deviceId,
    sequence: 42,
    timestampUs: 420000,
    acceleration: {
      x: p.accelerationMps2[0],
      y: p.accelerationMps2[1],
      z: p.accelerationMps2[2],
    },
    angularVelocity: {
      x: p.angularVelocityRadps[0],
      y: p.angularVelocityRadps[1],
      z: p.angularVelocityRadps[2],
    },
  });
  assert.deepEqual(
    fromProtocolSample(s, {
      sessionId: p.sessionId,
      origin: "synthetic",
      batteryPercent: p.batteryPercent,
    }),
    p,
  );
});
test("adapter refuses to relabel real data as simulated", () => {
  const s = toProtocolSample(recording().packets[0]);
  for (const origin of ["real_unverified", "real_verified"] as const)
    assert.throws(
      () =>
        fromProtocolSample(s, { sessionId: "x", origin, batteryPercent: 50 }),
      /synthetic/,
    );
});
test("adapter builds a synthetic protocol session with stance and node metadata", () => {
  const { session, samples } = toProtocolSession(recording(), {
    ownerId: "owner",
    startedAtUtc: "2026-12-22T00:00:00Z",
    endedAtUtc: null,
  });
  assert.equal(session.protocolVersion, SENSOR_PROTOCOL_VERSION);
  assert.equal(session.origin, "synthetic");
  assert.equal(session.stance, "Goofy");
  assert.equal(session.units.time, "us");
  assert.equal(session.nodes.length, 1);
  assert.equal(session.nodes[0].placement, "board");
  assert.equal(session.nodes[0].quality.receivedSamples, 300);
  assert.equal(session.nodes[0].calibration!.status, "unverified");
  assert.deepEqual(validateNodeStreams(session.nodes, samples), []);
});
test("nodes keep independent sequences and clocks", () => {
  assert.deepEqual(
    [...nodePlacements],
    ["board", "front_boot", "waist", "goggle"],
  );
  const nodes = nodePlacements.map((p) => node(`pod-${p}`, p));
  // Interleaved delivery: equal sequences and unrelated clock origins are valid.
  const samples = [0, 1, 2].flatMap((i) =>
    nodes.map((n, k) => sample(n.deviceId, i, k * 5_000_000 + i * 10_000)),
  );
  assert.deepEqual(validateNodeStreams(nodes, samples), []);
  const bad = validateNodeStreams(nodes, [
    ...samples,
    sample("pod-waist", 2, 10_020_000),
    sample("pod-board", 3, 15_000),
    sample("pod-board", 3, 30_000.5),
    sample("unknown", 0, 0),
  ]);
  assert.equal(bad.length, 4);
  assert.match(bad[0], /pod-waist.*sequence/);
  assert.match(bad[1], /pod-board.*timestamp/);
  assert.match(bad[2], /integer/);
  assert.match(bad[3], /unknown/);
  assert.match(validateNodeStreams([nodes[0], nodes[0]], [])[0], /duplicate/i);
});
