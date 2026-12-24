import assert from "node:assert/strict";
import test from "node:test";
import { findings, silent, startOf } from "../src/features/recording/model";
import type { PhoneCheck } from "../src/features/recording/native";
import { fitBox, flatten } from "../src/features/coach/day/model";
import type { RideDay } from "@snowmate/ride-track";
const good: PhoneCheck = {
  supported: true,
  simulator: false,
  services: true,
  location: "granted",
  precise: true,
  motion: "granted",
  notifications: "granted",
  lowPower: false,
  freeBytes: 50e9,
  battery: 1,
  barometer: true,
  accelerometer: true,
  gyroscope: true,
};
test("everything that spoils a recording is said before the start", () => {
  assert.deepEqual(findings(good), []);
  const level = (change: Partial<PhoneCheck>) =>
    findings({ ...good, ...change }).map((f) => f.level);
  for (const change of [
    { supported: false },
    { services: false },
    { location: "denied" },
    { precise: false },
    { freeBytes: 0.1e9 },
  ] as Partial<PhoneCheck>[])
    assert.deepEqual(level(change), ["stop"], JSON.stringify(change));
  for (const change of [
    { motion: "denied" },
    { notifications: "denied" },
    { lowPower: true },
    { battery: 0.4 },
    { freeBytes: 0.8e9 },
    { barometer: false },
  ] as Partial<PhoneCheck>[])
    assert.deepEqual(level(change), ["warn"], JSON.stringify(change));
  // Not asked yet: Start asks, and precision is unknown until then.
  assert.deepEqual(
    level({
      location: "undetermined",
      precise: false,
      motion: "undetermined",
      notifications: "undetermined",
      battery: null,
    }),
    [],
  );
});
test("a sensor that never starts or falls silent is noticed", () => {
  const status = {
    recording: true as const,
    id: "ride-20270105-093000",
    startedAtMs: 0,
    nowMs: 10_000,
    bytes: 1,
    agesS: { gps: 1, acceleration: 9 },
    accuracyM: 5,
    battery: 1,
    problem: null,
  };
  assert.equal(silent(status, "gps"), false);
  assert.equal(silent(status, "acceleration"), true);
  assert.equal(silent(status, "pressure"), false);
  assert.equal(silent({ ...status, nowMs: 21_000 }, "pressure"), true);
});
test("the name of a recording holds its start, and nothing else is a date", () => {
  assert.equal(
    startOf("ride-20270105-093015")?.getTime(),
    new Date(2027, 0, 5, 9, 30, 15).getTime(),
  );
  assert.equal(startOf("other"), null);
});
test("a real place of any shape gets a readable drawing", () => {
  for (const [w, h] of [
    [40_000, 10],
    [3, 9000],
    [0, 0],
  ] as const) {
    const box = fitBox([
        [
          [5, 5],
          [5 + w, 5 + h],
        ],
      ]),
      ratio = box.width / box.height;
    assert.ok(ratio > 0.5 && ratio < 2, `${ratio}`);
    assert.ok(box.x < 5 && box.x + box.width > 5 + w);
    assert.ok(box.y < 5 && box.y + box.height > 5 + h);
  }
  const empty = {
    origin: "real_unverified",
    segments: [],
  } as unknown as RideDay;
  assert.ok(Number.isFinite(flatten(empty).scale));
});
