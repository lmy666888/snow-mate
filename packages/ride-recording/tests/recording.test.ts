import assert from "node:assert/strict";
import test from "node:test";
import { analyseRecording } from "../src/index";
import { HEADER, chunkWriter, crc32, utf8 } from "../src/format";
import { HEAD, join, read, second } from "./build";
const near = (a: number, b: number, by: number) =>
  assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
/** Plain seconds from a to b. */
const seconds = (
  w: ReturnType<typeof chunkWriter>,
  a: number,
  b: number,
  more: Omit<Parameters<typeof second>[1], "at"> = {},
) =>
  Array.from({ length: b - a + 1 }, (_, i) =>
    second(w, { at: a + i, ...more }),
  ).flat();
function minute() {
  const w = chunkWriter();
  return [w.start(HEAD), ...seconds(w, 0, 60), w.event({ name: "stop" })];
}
test("the checksum is the common CRC-32", () => {
  const bytes = utf8("123456789");
  assert.equal(crc32(bytes, 0, bytes.length), 0xcbf43926);
});
test("units and signs follow ride-track", () => {
  const r = read(join(minute()))!;
  // 85.5 kPa
  near(r.input.pressure[0]!.hPa, 855, 0.001);
  const w = r.input.motion[100]!;
  // At rest iOS reports -1 g on the axis that points up; specific force is +g.
  near(w.meanMps2, 9.80665, 1e-4);
  // Counter-clockwise seen from above is left, and left is positive.
  near(w.yawRadps, 0.5, 1e-6);
  assert.equal(r.input.gps[0]!.altitudeM, 1500);
  assert.equal(r.input.gps[0]!.accuracyM, 4);
});
test("GPS, pressure and motion share one clock that starts at zero", () => {
  const r = read(join(minute()))!;
  assert.equal(r.durationUs, 60e6);
  assert.equal(r.startedAtMs, 1.8e12);
  assert.equal(r.input.gps[0]!.timestampUs, 0.8e6);
  assert.equal(r.input.pressure[0]!.timestampUs, 0.7e6);
  assert.equal(r.input.motion[0]!.timestampUs, 0.1e6);
  assert.equal(r.input.gps.length, 60);
});
test("sleep and a corrected wall clock do not move the data", () => {
  const w = chunkWriter(),
    r = read(
      join([
        w.start(HEAD),
        ...seconds(w, 0, 10),
        // Uptime stood still for 30 s, and the network moved the time by 2 s.
        ...seconds(w, 41, 50, { slept: 30e6, wallShift: -2e6 }),
      ]),
    )!;
  const times = r.input.gps.map((g) => g.timestampUs / 1e6);
  assert.equal(times.length, 20);
  near(times[9]!, 9.8, 1e-3);
  near(times[10]!, 40.8, 1e-3);
  near(times.at(-1)!, 49.8, 1e-3);
  near(r.input.pressure.at(-1)!.timestampUs / 1e6, 49.7, 1e-3);
  near(r.input.motion.at(-1)!.timestampUs / 1e6, 49.9, 1e-3);
  assert.equal(r.interruptions.length, 1);
});
test("after a reboot the wall clock bridges the pause", () => {
  const w = chunkWriter(),
    first = [w.start(HEAD), ...seconds(w, 0, 10)];
  const later = w.start({ ...HEAD, resumed: true }),
    // Both other clocks start again near zero, ten minutes later.
    marks = [0, 1, 2].map((n) =>
      w.clock({
        wallUs: 1.8e15 + (610 + n) * 1e6,
        uptimeUs: (5 + n) * 1e6,
        continuousUs: (5 + n) * 1e6,
      }),
    );
  const r = read(
    join([
      ...first,
      later,
      marks[0]!,
      marks[1]!,
      w.pressure([{ uptimeUs: 5.5e6, kPa: 80 }]),
      marks[2]!,
    ]),
  )!;
  assert.equal(r.durationUs, 612e6);
  assert.deepEqual(r.interruptions, [{ startUs: 10e6, endUs: 610e6 }]);
  near(r.input.pressure.at(-1)!.timestampUs / 1e6, 610.5, 1e-3);
});
test("a file cut at any byte keeps everything before the cut", () => {
  const parts = minute(),
    whole = join(parts),
    // Every cut within the last two seconds, and coarser ones over the file.
    tail = parts.slice(-11).reduce((n, p) => n + p.length, 0);
  const cuts = [
    ...Array.from({ length: 300 }, (_, i) =>
      Math.floor((i * whole.length) / 300),
    ),
    ...Array.from(
      { length: Math.ceil(tail / 7) },
      (_, i) => whole.length - i * 7,
    ),
  ];
  for (const cut of cuts) {
    let end = 0,
      full = 0;
    for (const p of parts) {
      if (end + p.length > cut) break;
      end += p.length;
      full++;
    }
    const r = read(whole.slice(0, cut));
    if (full < 2) assert.equal(r, null);
    else {
      assert.equal(r!.damagedBytes, cut - end);
      assert.equal(r!.missingChunks, 0);
      assert.equal(
        r!.input.gps.length,
        Math.min(60, Math.floor((full + 1) / 5)),
        `cut ${cut}`,
      );
      assert.equal(r!.stopped, cut === whole.length);
    }
  }
});
test("damage in the middle costs only the damaged chunk", () => {
  const parts = minute(),
    whole = join(parts);
  const starts: number[] = [];
  parts.reduce((n, p) => (starts.push(n), n + p.length), 0);
  // Chunk 53 is the GPS chunk of second 11. Its checksum, length, name, payload.
  const at = starts[53]!;
  for (const offset of [0, 5, 8, 12, 13, 14, 15, 16, HEADER + 3]) {
    const bytes = whole.slice();
    bytes[at + offset]! ^= 0x15;
    for (const step of [bytes.length, 997]) {
      const r = read(bytes, step)!;
      assert.equal(r.input.gps.length, 59, `offset ${offset}`);
      assert.equal(r.input.pressure.length, 60);
      assert.equal(r.missingChunks, 1);
      assert.equal(r.damagedBytes, parts[53]!.length);
      assert.ok(r.stopped);
    }
  }
  // A torn end, and then a new start of the app in the same file.
  const w = chunkWriter(),
    again = [w.start(HEAD), ...seconds(w, 70, 80)];
  const r = read(join([whole.slice(0, whole.length - 700), ...again]))!;
  assert.equal(r.durationUs, 80e6);
  assert.equal(r.missingChunks, 0);
  assert.equal(r.stopped, false);
});
test("the size of the pieces read makes no difference", () => {
  const bytes = join(minute());
  assert.deepEqual(read(bytes, 777), read(bytes));
});
test("noise, an empty file and another file are not recordings", () => {
  let s = 1;
  const noise = Uint8Array.from(
    { length: 50_000 },
    () => (s = (s * 16807) % 2147483647) & 255,
  );
  for (const bytes of [new Uint8Array(), noise, utf8("SNWR".repeat(5000))])
    assert.equal(read(bytes), null);
});
test("the self check reports the real rate and every pause", () => {
  const w = chunkWriter(),
    r = read(
      join([
        w.start(HEAD),
        ...seconds(w, 0, 100),
        ...seconds(w, 101, 160, { rest: { gps: false } }),
        ...seconds(w, 161, 200, { rest: { motion: false } }),
      ]),
    )!;
  const { gps, acceleration, rotation, pressure } = r.streams;
  near(gps.hz!, 1, 0.02);
  near(gps.longestS, 61, 0.01);
  near(gps.lostS, 61, 0.01);
  assert.equal(gps.gaps.length, 1);
  near(acceleration.hz!, 100, 0.5);
  // Silence up to the end is a gap as well.
  near(acceleration.lostS, 40, 0.1);
  near(rotation.lostS, 40, 0.1);
  assert.equal(pressure.lostS, 0);
  assert.deepEqual(r.interruptions, []);
});
test("cached, repeated and invalid fixes are left out", () => {
  const w = chunkWriter(),
    fix = (at: number, accuracyM = 4) => ({
      wallUs: 1.8e15 + at * 1e6,
      lat: 45,
      lon: -150,
      accuracyM,
      altitudeM: 1500,
      verticalAccuracyM: -1,
    });
  const r = read(
    join([
      w.start(HEAD),
      ...second(w, { at: 0 }),
      ...second(w, { at: 5, rest: { gps: false } }),
      w.gps([fix(-264), fix(1), fix(1), fix(2, -1), fix(3)]),
    ]),
  )!;
  assert.deepEqual(
    r.input.gps.map((g) => [g.timestampUs, g.altitudeM]),
    [
      [1e6, null],
      [3e6, null],
    ],
  );
});
test("a recording is real unless it says that it was generated", () => {
  const w = chunkWriter();
  for (const [origin, expected] of [
    ["synthetic", "synthetic"],
    ["real_unverified", "real_unverified"],
    // Nothing on the phone can verify itself.
    ["real_verified", "real_unverified"],
    [undefined, "real_unverified"],
  ])
    assert.equal(
      read(join([w.start({ origin }), ...second(w, { at: 0 })]))!.input.origin,
      expected,
    );
});
test("nothing is analysed across a time without any recording", () => {
  const w = chunkWriter(),
    r = read(
      join([
        w.start(HEAD),
        ...seconds(w, 0, 30),
        w.start(HEAD),
        ...seconds(w, 930, 960),
      ]),
    )!;
  assert.deepEqual(r.interruptions, [{ startUs: 30e6, endUs: 930e6 }]);
  assert.deepEqual(analyseRecording(r).segments, []);
});
