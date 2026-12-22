import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LabSession,
  Pipeline,
  SimulatedSensorProvider,
  type Config,
} from "../src/engine";
import {
  DEG,
  G,
  gaussian,
  idealCarve,
  packet,
  type V3,
} from "./motion-fixture";

const HZ = 100,
  V = 10,
  STILL = 2;
/** 2 s still, then 60 s of linked turns with a 4 s left+right period. */
function run(peakDeg: number, seed: number, speedError: number | null) {
  const noise = gaussian(seed),
    pipeline = new Pipeline(HZ, "test"),
    w = (2 * Math.PI) / 4;
  let sum = 0,
    max = 0,
    count = 0,
    irregular = 0;
  for (let i = 0; i < (STILL + 60) * HZ; i++) {
    const t = i / HZ - STILL,
      moving = t >= 0,
      phi = moving ? peakDeg * DEG * Math.sin(w * t) : 0,
      phiDot = moving ? peakDeg * DEG * w * Math.cos(w * t) : 0,
      ideal = idealCarve(phi, phiDot, V);
    const accel = ideal.accel.map((x) => x + 0.1 * noise()) as V3,
      gyro = ideal.gyro.map((x) => x + 0.005 + 0.005 * noise()) as V3;
    const speed =
      speedError === null ? undefined : (moving ? V : 0) + speedError;
    assert.ok(pipeline.accept(packet(i, i / HZ, accel, gyro, speed)));
    if (!moving) continue;
    const roll = pipeline.result.rollFromHorizontalDeg;
    assert.ok(typeof roll === "number", `no roll at ${t}s`);
    const error = Math.abs(roll - phi / DEG);
    sum += error * error;
    max = Math.max(max, error);
    count++;
    if (pipeline.result.classification === "Irregular motion") irregular++;
  }
  return { rmse: Math.sqrt(sum / count), max, irregular, pipeline };
}
for (const [name, speedError, rmseLimit, maxLimit] of [
  ["speed-aided, +1 m/s speed error", 1, 1.5, 3],
  ["inertial-only", null, 3, 5],
] as const)
  test(`simulated linked turns: ${name}`, (t) => {
    for (const peak of [20, 30, 45, 60]) {
      let rmse = 0,
        max = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const r = run(peak, seed, speedError);
        rmse = Math.max(rmse, r.rmse);
        max = Math.max(max, r.max);
        assert.equal(r.irregular, 0, `${peak}° seed ${seed} irregular`);
        assert.equal(
          r.pipeline.result.attitudeMode,
          speedError === null ? "inertial-only" : "speed-aided",
        );
      }
      t.diagnostic(
        `${peak}° worst of 10 seeds: RMSE ${rmse.toFixed(2)}°, max ${max.toFixed(2)}°`,
      );
      assert.ok(rmse <= rmseLimit, `${peak}° RMSE ${rmse}`);
      assert.ok(max <= maxLimit, `${peak}° max ${max}`);
    }
  });
test("steady ideal carves keep their edge angle, direction and label", () => {
  for (const peak of [20, 30, 45, 60])
    for (const side of [-1, 1]) {
      const p = new Pipeline(HZ, "test", "Regular");
      for (let i = 0; i < 600; i++) {
        // 2 s still, 1 s smooth entry, then a held edge angle.
        const x = Math.min(1, Math.max(0, i / HZ - STILL)),
          target = side * peak * DEG,
          phi = target * (3 * x * x - 2 * x * x * x),
          c = idealCarve(phi, target * (6 * x - 6 * x * x), V);
        p.accept(packet(i, i / HZ, c.accel, c.gyro));
        assert.notEqual(p.result.classification, "Irregular motion");
      }
      assert.ok(Math.abs(p.result.rollFromHorizontalDeg! - side * peak) < 1);
      assert.equal(
        p.result.classification,
        side < 0 ? "Left turn" : "Right turn",
      );
    }
});
test("toe edge is right for Regular and left for Goofy; unknown stance has no edge", () => {
  const edge = (stance: "Regular" | "Goofy" | null, side: number) => {
    const p = new Pipeline(HZ, "test", stance);
    for (let i = 0; i < 400; i++) {
      const x = Math.min(1, Math.max(0, i / HZ - STILL)),
        c = idealCarve(side * 0.5 * x, x > 0 && x < 1 ? side * 0.5 : 0, V);
      p.accept(packet(i, i / HZ, c.accel, c.gyro));
    }
    return p.result.edge;
  };
  assert.equal(edge("Regular", 1), "toe");
  assert.equal(edge("Regular", -1), "heel");
  assert.equal(edge("Goofy", 1), "heel");
  assert.equal(edge("Goofy", -1), "toe");
  assert.equal(edge(null, 1), null);
});
test("calibration estimates bias when still and refuses motion", () => {
  const still = new Pipeline(HZ, "test");
  for (let i = 0; i < 250; i++)
    still.accept(packet(i, i / HZ, [0, 0, G], [0.01, -0.02, 0.005]));
  assert.equal(still.result.attitudeStatus, "calibrated");
  assert.ok(Math.abs(still.gyroBias[1] + 0.02) < 1e-9);

  const moving = new Pipeline(HZ, "test");
  for (let i = 0; i < 250; i++) {
    const w = 3,
      phi = 0.3 * Math.sin((w * i) / HZ),
      c = idealCarve(phi, 0.3 * w * Math.cos((w * i) / HZ), V);
    moving.accept(packet(i, i / HZ, c.accel, c.gyro));
  }
  assert.equal(moving.result.attitudeStatus, "rejected");
  assert.match(moving.result.attitudeMessage, /still/i);
  assert.equal(moving.result.rollFromHorizontalDeg, null);
  assert.equal(moving.result.attitudeMode, null);
  // Holding still afterwards recovers without a new session.
  for (let i = 250; i < 700; i++)
    moving.accept(packet(i, i / HZ, [0, 0, G], [0, 0, 0]));
  assert.equal(moving.result.attitudeStatus, "calibrated");
});
test("a long gap invalidates attitude; stale speed is not used", () => {
  const p = new Pipeline(HZ, "test");
  for (let i = 0; i < 300; i++)
    p.accept(packet(i, i / HZ, [0, 0, G], [0, 0, 0], 0));
  assert.equal(p.result.attitudeMode, "speed-aided");
  for (let i = 300; i < 500; i++)
    p.accept(packet(i, i / HZ, [0, 0, G], [0, 0, 0]));
  assert.equal(p.result.attitudeMode, "inertial-only");
  p.accept(packet(600, 6, [0, 0, G], [0, 0, 0]));
  assert.equal(p.result.rollFromHorizontalDeg, null);
  assert.equal(p.result.attitudeStatus, "calibrating");
});
test("simulated carving is a balanced turn with roll opposite to yaw", () => {
  const config: Config = { hz: 100, seed: 42, noise: 0, drift: 0, loss: 0 };
  for (const [scenario, sign] of [
    ["Left carving turn", 1],
    ["Right carving turn", -1],
  ] as const) {
    const s = new LabSession(config, "test", "Goofy");
    s.recording = true;
    s.start();
    for (let i = 0; i < 250; i++) s.tick();
    s.scenario(scenario);
    for (let i = 0; i < 500; i++) s.tick();
    const r = s.pipeline.result,
      last = s.session.packets.at(-1)!;
    assert.equal(s.session.stance, "Goofy");
    assert.ok(Math.sign(last.angularVelocityRadps[2]) === sign);
    assert.ok(Math.abs(last.accelerationMps2[1]) < 0.01, "balanced: ay≈0");
    assert.ok(r.rollFromHorizontalDeg! * sign < -20);
    assert.ok(
      Math.abs(r.rollFromHorizontalDeg! - s.provider.trueRollDeg) < 0.5,
    );
    assert.equal(r.edge, sign > 0 ? "toe" : "heel");
  }
});
test("simulated speed reference is optional and reported in packets", () => {
  const config: Config = { hz: 50, seed: 1, noise: 0, drift: 0, loss: 0 };
  const plain = new SimulatedSensorProvider(config, "test");
  plain.connect();
  assert.equal(plain.next()!.speed, undefined);
  const aided = new SimulatedSensorProvider(
    { ...config, speedReference: true },
    "test",
  );
  aided.connect();
  assert.equal(aided.next()!.speed!.forwardMps, 0);
});
