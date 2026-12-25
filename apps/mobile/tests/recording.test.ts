import assert from "node:assert/strict";
import test from "node:test";
import { findings, silent, startOf } from "../src/features/recording/model";
import type { PhoneCheck } from "../src/features/recording/native";
import { moved, zoomed } from "../src/features/recording/curveSpan";
import { fitBox, flatten } from "../src/features/coach/day/model";
import type { RideDay, RunSegment } from "@snowmate/ride-track";
import { lightOf } from "../src/features/recording/light";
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
    // iOS never answered: said, but no reason not to record.
    { notifications: "unknown" },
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
test("zooming keeps the moment on the screen and stays inside the recording", () => {
  const whole: [number, number] = [0, 28_800];
  let span = whole;
  for (let i = 0; i < 8; i++) {
    span = zoomed(span, whole, 28_790, 1 / 4);
    assert.ok(span[0] <= 28_790 && span[1] >= 28_790);
    assert.ok(span[0] >= 0 && span[1] <= 28_800);
  }
  assert.equal(span[1] - span[0], 60);
  assert.deepEqual(moved(span, whole, 0.5), span, "nothing after the end");
  assert.deepEqual(moved([60, 120], whole, -0.5), [30, 90]);
  assert.deepEqual(zoomed([60, 120], whole, 90, 1e6), whole);
  // Shorter than the closest zoom.
  assert.deepEqual(zoomed([0, 20], [0, 20], 5, 1 / 4), [0, 20]);
});

test("the light of a replay is that of the ride, not of the moment it is opened", () => {
  const run = (minutes: number, place = true) =>
      ({
        startUs: minutes * 60e6,
        track: place ? [[{ lat: 39.6, lon: -106.4 }]] : [],
      }) as unknown as RunSegment,
    id = "ride-20270105-090000",
    // Nine in the morning in Colorado, whatever clock this computer has
    began = Date.parse("2027-01-05T09:00-07:00"),
    look = (minutes: number) => lightOf(id, run(minutes), began, "en-GB");
  assert.deepEqual(look(30), { look: "dawn", time: "09:30" });
  assert.deepEqual(look(4 * 60), { look: "dawn", time: "13:00" });
  assert.deepEqual(look(7 * 60 + 25), { look: "sunset", time: "16:25" });
  assert.deepEqual(look(10 * 60), { look: "night", time: "19:00" });
  // No place or no real time: the phone's own clock decides.
  assert.equal(lightOf(id, run(600, false), began, "en").look, "night");
  assert.equal(lightOf(id, run(30), 0, "en").look, "dawn");
  assert.deepEqual(lightOf("other", run(30, false), 0, "en"), {
    look: "sunset",
    time: null,
  });
});
