import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SimulatedSensorProvider,
  LabSession,
  Pipeline,
  validatePacket,
  exportJSON,
  exportCSV,
  scenarios,
  type Config,
} from "../src/engine";
const config: Config = { hz: 50, seed: 42, noise: 0.05, drift: 0, loss: 0 };
function provider(c: Config = config) {
  const p = new SimulatedSensorProvider(c, "test");
  p.connect();
  return p;
}
test("same seed, scenario and configuration reproduce exact samples", () => {
  const a = provider({ ...config, loss: 0.2 }),
    b = provider({ ...config, loss: 0.2 });
  a.scenario = b.scenario = "Irregular motion";
  assert.deepEqual(
    Array.from({ length: 1000 }, () => a.next()),
    Array.from({ length: 1000 }, () => b.next()),
  );
  const c = provider({ ...config, seed: 43 });
  assert.notDeepEqual(c.next(), provider().next());
});
test("all supported rates produce exact monotonic 1-second schedules", () => {
  for (const hz of [25, 50, 100] as const) {
    const p = provider({ ...config, hz });
    const packets = Array.from({ length: hz + 1 }, () => p.next()!);
    assert.equal(packets.at(-1)!.timestampUs, 1_000_000);
    assert.equal(packets.at(-1)!.sequence, hz);
    assert.equal(packets[1].timestampUs, 1_000_000 / hz);
  }
});
test("schema rejects malformed vectors, origins, ranges, GPS and unknown version", () => {
  const p = provider().next()!;
  assert.ok(validatePacket(p));
  for (const delta of [
    { origin: "real" },
    { schema: "unknown" },
    { accelerationMps2: [0, 0, NaN] },
    { angularVelocityRadps: [0, 0] },
    { accelerationMps2: new Array(3) },
    { gps: null },
    { sequence: -1 },
    { timestampUs: Infinity },
    { batteryPercent: 101 },
    { connection: "disconnected" },
    {
      gps: { source: "phone", latitudeDeg: 91, longitudeDeg: 0, accuracyM: 1 },
    },
  ])
    assert.equal(validatePacket({ ...p, ...delta }), false);
});
test("validation rejects duplicates, backwards time, wrong sessions and cadence", () => {
  const p = provider(),
    pipeline = new Pipeline(50, "test"),
    first = p.next()!;
  assert.ok(pipeline.accept(first));
  assert.equal(pipeline.accept(first), false);
  assert.equal(pipeline.accept({ ...p.next()!, sessionId: "other" }), false);
  assert.equal(pipeline.accept({ ...p.next()!, timestampUs: 0 }), false);
  assert.equal(
    pipeline.accept({ ...p.next()!, timestampUs: 1_000_000 }),
    false,
  );
  assert.equal(pipeline.rejected, 4);
});
test("lifecycle freezes paused time, resumes and ends irreversibly", () => {
  const s = new LabSession(config, "test");
  s.recording = true;
  s.tick();
  assert.equal(s.provider.sequence, 0);
  s.start();
  s.tick();
  s.pause();
  s.tick();
  assert.equal(s.provider.sequence, 1);
  s.resume();
  s.tick();
  s.finish();
  s.resume();
  s.start();
  s.tick();
  assert.equal(s.provider.sequence, 2);
  assert.equal(s.session.packets.length, 2);
});
test("seeded packet loss is counted exactly including leading gaps", () => {
  const p = provider({ ...config, loss: 0.3 }),
    pipeline = new Pipeline(50, "test");
  for (let i = 0; i < 1000; i++) {
    const packet = p.next();
    if (packet) pipeline.accept(packet);
  }
  const last = pipeline.buffer.at(-1)!;
  assert.equal(pipeline.received + pipeline.missing, last.sequence + 1);
  assert.ok(pipeline.missing > 0);
  assert.ok(pipeline.buffer.length <= 250);
});
test("interruption advances sensor time and recovery reveals missing sequences", () => {
  const s = new LabSession(config, "test");
  s.start();
  for (let i = 0; i < 10; i++) s.tick();
  s.provider.disconnect();
  for (let i = 0; i < 25; i++) s.tick();
  assert.equal(s.pipeline.received, 10);
  s.provider.connect();
  s.tick();
  assert.equal(s.pipeline.missing, 25);
  assert.equal(s.pipeline.received, 11);
});
test("stationary feature calculations preserve gravity and zero rotation", () => {
  const p = provider({ ...config, noise: 0 }),
    pipeline = new Pipeline(50, "test");
  for (let i = 0; i < 100; i++) pipeline.accept(p.next());
  assert.equal(pipeline.result.accelerationMagnitude, 9.80665);
  assert.equal(pipeline.result.angularMagnitude, 0);
  assert.equal(pipeline.result.rollFromHorizontalDeg, 0);
  assert.equal(pipeline.result.classification, "Stationary");
});
test("baseline scenarios derive expected transparent classifications", () => {
  for (const scenario of scenarios) {
    const p = provider({ ...config, noise: 0 }),
      pipeline = new Pipeline(50, "test");
    p.scenario = scenario;
    for (let i = 0; i < 100; i++) pipeline.accept(p.next());
    const expected = {
      Stationary: "Stationary",
      "Straight skiing": "Straight / low motion",
      "Left carving turn": "Left turn",
      "Right carving turn": "Right turn",
      Braking: "Braking",
      "Irregular motion": "Irregular motion",
    }[scenario];
    assert.equal(pipeline.result.classification, expected, scenario);
    if (scenario.includes("carving")) assert.equal(pipeline.turns, 1);
  }
});
test("recorded JSON and CSV preserve actual samples; replay matches original analysis", () => {
  const s = new LabSession(config, "test");
  s.recording = true;
  s.start();
  s.scenario("Left carving turn");
  for (let i = 0; i < 100; i++) s.tick();
  s.finish();
  const parsed = JSON.parse(exportJSON(s.session));
  assert.deepEqual(parsed.packets, s.session.packets);
  assert.equal(parsed.origin, "simulated");
  const rows = exportCSV(s.session).split("\n");
  assert.equal(rows.length, 101);
  assert.ok(rows[0].includes("ax_mps2"));
  assert.ok(rows[1].includes('"simulated"'));
  assert.deepEqual(s.replay().summary(), s.pipeline.summary());
  assert.deepEqual(s.replay().result, s.pipeline.result);
});
