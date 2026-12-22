import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseLog, type ParsedLog } from "@snowmate/motion-log";
import {
  Pipeline,
  SimulatedSensorProvider,
  validatePacket,
  validateRecordedPacket,
} from "../src/engine";
import { toRecordedPacket } from "../src/protocol-adapter";

function load(name: string): ParsedLog {
  return parseLog(
    new Uint8Array(
      readFileSync(
        new URL(
          `../../../tools/motion-log/tests/fixtures/${name}`,
          import.meta.url,
        ),
      ),
    ),
  );
}
/** The fixtures are synthetic; this stands in for a log from a sensor. */
function asReal(log: ParsedLog): ParsedLog {
  return { ...log, header: { ...log.header, origin: "real_unverified" } };
}
function replay(log: ParsedLog) {
  const { nominalHz, sessionId, origin } = log.header,
    pipeline = new Pipeline(nominalHz, sessionId, null, origin);
  for (let i = 0; i < log.count; i++) pipeline.accept(toRecordedPacket(log, i));
  return pipeline;
}

test("an imported recording calibrates, keeps its gap and reports its origin", () => {
  const p = replay(asReal(load("dropped.smb")));
  assert.deepEqual([p.received, p.missing, p.rejected], [987, 13, 0]);
  assert.equal(p.summary().origin, "real_unverified");
  assert.equal(p.result.attitudeStatus, "calibrated");
  assert.ok(Math.abs(p.result.rollFromHorizontalDeg!) < 1);
  assert.equal(p.result.edge, null);
});
test("replay starts at time zero even when the device clock wrapped", () => {
  const log = load("wrap.smb");
  assert.ok(log.timestampUs[0] > 4e9);
  assert.equal(toRecordedPacket(log, 0).timestampUs, 0);
  assert.equal(replay(log).rejected, 0);
});
test("measured and simulated packets cannot stand in for each other", () => {
  const log = asReal(load("normal.smb")),
    real = toRecordedPacket(log, 0),
    provider = new SimulatedSensorProvider(
      { hz: 100, seed: 1, noise: 0, drift: 0, loss: 0 },
      log.header.sessionId,
    );
  provider.connect();
  const simulated = provider.next()!;
  assert.equal(validatePacket(real), false);
  assert.equal(validateRecordedPacket(simulated), false);
  assert.equal(validatePacket({ ...real, origin: "simulated" }), false);
  assert.equal(validateRecordedPacket({ ...real, origin: "simulated" }), false);
  assert.equal(
    validateRecordedPacket({ ...real, origin: "real_verified" }),
    false,
  );
  assert.equal(new Pipeline(200, log.header.sessionId).accept(real), false);
  assert.equal(
    new Pipeline(200, log.header.sessionId, null, "real_unverified").accept(
      simulated,
    ),
    false,
  );
});
