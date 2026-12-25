import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_DAY } from "../../ride-track/src/synthetic";
import { summarise } from "../src/index";
import { HEADER, chunkWriter, utf8 } from "../src/format";
import { writeSyntheticDay } from "../src/synthetic";
import { HEAD, join, read, second } from "./build";
/** The first chunk of the file says where it comes from. It must not be needed. */
function minute() {
  const w = chunkWriter();
  return [
    w.start(HEAD),
    ...Array.from({ length: 61 }, (_, at) => second(w, { at })).flat(),
    w.event({ name: "stop" }),
  ];
}
const parts = minute(),
  whole = join(parts),
  startBytes = parts[0]!.length,
  intact = read(whole)!;
/** Everything measured is there, only the origin is unknown. */
function complete(bytes: Uint8Array, name: string) {
  for (const step of [bytes.length, 777]) {
    const r = read(bytes, step);
    assert.ok(r, `${name}: nothing was read`);
    assert.equal(r.damagedStart, true, name);
    assert.equal(r.input.origin, "real_unverified", name);
    assert.equal(r.device, "", name);
    assert.deepEqual(
      { ...r.input, origin: "" },
      { ...intact.input, origin: "" },
    );
    assert.deepEqual(r.streams, intact.streams);
    assert.deepEqual(r.curves, intact.curves);
    assert.equal(r.durationUs, intact.durationUs);
    assert.equal(r.startedAtMs, intact.startedAtMs);
    assert.equal(r.stopped, true);
    assert.equal(r.missingChunks, 1);
  }
}
test("any single wrong bit in the start chunk costs only the start chunk", () => {
  assert.equal(intact.damagedStart, false);
  for (let bit = 0; bit < startBytes * 8; bit++) {
    const bytes = whole.slice();
    bytes[bit >> 3]! ^= 1 << (bit & 7);
    if (bit % 37 && bit >= HEADER * 8) {
      assert.ok(read(bytes), `bit ${bit}: nothing was read`);
      continue;
    }
    complete(bytes, `bit ${bit}`);
  }
});
test("a file without any start chunk is read", () =>
  complete(whole.slice(startBytes), "no start"));
test("a damaged first kilobyte costs only the chunks it touches", () => {
  for (const [name, spoil] of [
    ["zeros", () => 0],
    ["other bits", (b: number) => b ^ 0xa5],
  ] as const) {
    const bytes = whole.slice();
    for (let i = 0; i < 1024; i++) bytes[i] = spoil(bytes[i]!);
    for (const step of [bytes.length, 777]) {
      const r = read(bytes, step);
      assert.ok(r, `${name}: nothing was read`);
      assert.equal(r.damagedStart, true);
      assert.equal(r.input.origin, "real_unverified");
      // Lost: start, two clocks, one fix, one pressure, one second of turning.
      assert.equal(r.missingChunks, 6);
      assert.equal(r.streams.gps.samples, 59);
      assert.equal(r.streams.pressure.samples, 59);
      assert.equal(r.streams.rotation.samples, 5900);
      // The push of the first second lies whole behind the damage, but before
      // the first clock that is left.
      assert.equal(r.streams.acceleration.samples, 6000);
      assert.equal(r.streams.acceleration.lostS, 0);
      assert.ok(r.durationUs >= 59e6 && r.durationUs <= 60e6);
      assert.equal(r.startedAtMs + r.durationUs / 1000, 1.8e12 + 60_000);
      assert.deepEqual(r.interruptions, []);
      assert.ok(r.stopped);
    }
  }
});
test("a later start of the app in the same file still tells the origin", () => {
  const w = chunkWriter(),
    again = [w.start(HEAD), ...second(w, { at: 70 }), ...second(w, { at: 71 })];
  const r = read(join([whole.slice(startBytes), ...again]))!;
  assert.equal(r.input.origin, "synthetic");
  assert.equal(r.device, "Test");
  assert.equal(r.damagedStart, true);
});
test("self check, day and curves work without the start of the file", () => {
  const day: Uint8Array[] = [];
  writeSyntheticDay(DEMO_DAY.slice(0, 12), 3, (b) => day.push(b));
  const good = summarise(read(join(day))!),
    bytes = join(day);
  bytes.fill(0, 0, 1024);
  const r = read(bytes);
  assert.ok(r, "nothing was read");
  const bad = summarise(r);
  assert.equal(bad.check.damagedStart, true);
  assert.equal(good.check.damagedStart, false);
  assert.equal(bad.day.origin, "real_unverified");
  const runs = (s: typeof bad) =>
    s.day.segments.filter((x) => x.kind === "run").length;
  assert.equal(runs(bad), runs(good));
  assert.ok(runs(good) > 1);
  assert.ok(Math.abs(bad.day.distanceM / good.day.distanceM - 1) < 0.01);
  assert.ok(good.curves.s.length - bad.curves.s.length <= 3);
  assert.ok(bad.trace.length > 0);
});
test("what is not a recording stays unreadable", () => {
  const w = chunkWriter(),
    start = w.start(HEAD),
    [clock, ...data] = second(w, { at: 1 }) as [Uint8Array, ...Uint8Array[]];
  for (const [name, bytes] of [
    ["text", utf8("Not a recording. ".repeat(500))],
    ["zeros", new Uint8Array(20_000)],
    ["only a start", start],
    ["a clock without data", clock],
    ["data without a clock", join(data)],
    ["only an event", w.event({ name: "stop" })],
  ] as const)
    assert.equal(read(bytes), null, name);
});
