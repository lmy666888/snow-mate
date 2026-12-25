import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_DAY } from "../../ride-track/src/synthetic";
import { summarise, viewCurves, type Curves } from "../src/index";
import { chunkWriter, type RawFix, type RawVector } from "../src/format";
import { writeSyntheticDay } from "../src/synthetic";
import { CONTINUOUS, HEAD, UPTIME, WALL, join, read } from "./build";
interface Moment {
  fix?: Partial<RawFix> | null;
  /** g at 100 Hz, over the length of the second. */
  push?: (i: number) => number;
  motion?: false;
  air?: false;
}
/** A phone lying still for `seconds`, except where `at` says something else. */
function phone(seconds: number, at: (s: number) => Moment | null): Curves {
  const w = chunkWriter(),
    parts = [w.start(HEAD)];
  for (let s = 0; s <= seconds; s++) {
    const now = s * 1e6,
      moment = at(s);
    if (!moment) continue;
    parts.push(
      w.clock({
        wallUs: WALL + now,
        uptimeUs: UPTIME + now,
        continuousUs: CONTINUOUS + now,
      }),
    );
    if (!s) continue;
    if (moment.fix !== null)
      parts.push(
        w.gps([
          {
            wallUs: WALL + now - 0.5e6,
            lat: 45,
            lon: -150,
            accuracyM: 5,
            altitudeM: 1500,
            verticalAccuracyM: 3,
            speedMps: 10,
            speedAccuracyMps: 0.5,
            ...moment.fix,
          },
        ]),
      );
    if (moment.air !== false)
      parts.push(w.pressure([{ uptimeUs: UPTIME + now - 0.5e6, kPa: 85 }]));
    if (moment.motion === false) continue;
    const samples = (z: (i: number) => number): RawVector[] =>
      Array.from({ length: 100 }, (_, i) => ({
        uptimeUs: UPTIME + now - 1e6 + i * 1e4,
        x: 0,
        y: 0,
        z: z(i),
      }));
    parts.push(
      w.rotation(samples(() => 0.5)),
      w.acceleration(samples(moment.push ?? (() => -1))),
    );
  }
  return summarise(read(join(parts))!).curves;
}
test("units: km/h, metres, g and degrees a second", () => {
  const c = phone(20, () => ({}));
  assert.equal(c.speed[10], 36);
  assert.ok(Math.abs(c.altitude[10]! - 1500) <= 1);
  // A phone at rest feels its own weight.
  assert.deepEqual([c.pushMax[10], c.pushMean[10]], [1, 1]);
  assert.deepEqual([c.turnMax[10], c.turnMean[10]], [29, 29]);
});
test("one sample of 10 ms stays visible at every zoom", () => {
  const seconds = 3 * 3600,
    spike = 7777,
    c = phone(seconds, (s) =>
      s === spike + 1 ? { push: (i) => (i === 37 ? -9.5 : -1) } : {},
    );
  for (const [from, to] of [
    [0, seconds],
    [6000, 9000],
    [spike - 30, spike + 30],
  ] as const) {
    const v = viewCurves(c, from, to),
      at = Math.floor((spike - from) / v.width);
    v.steps.forEach((s, i) => {
      assert.equal(s.pushMax, i === at ? 9.5 : 1);
      assert.ok(s.pushMean! < 1.1);
    });
  }
});
test("lines stop at gaps and go on after them", () => {
  const c = phone(600, (s) => (s > 200 && s <= 400 ? null : {})),
    v = viewCurves(c, 0, 600);
  for (const key of ["speed", "altitude"] as const) {
    assert.equal(v[key].length, 2, key);
    assert.ok(v[key][0]!.at(-1)![0] <= 200 && v[key][1]![0]![0] >= 399);
  }
  for (const key of ["push", "turn"] as const)
    assert.equal(v[key].length, 2, key);
  const inside = v.steps[Math.floor(300 / v.width)]!;
  assert.ok(Object.values(inside).every((value) => value === null));
  // Shorter than one step, and still a break.
  const short = viewCurves(
    phone(3600, (s) => (s === 1800 ? { motion: false } : {})),
    0,
    3600,
  );
  assert.equal(short.push.length, 2);
  assert.equal(short.speed.length, 1);
});
test("an unknown or poor speed is no speed, and standing still is zero", () => {
  const cases: [Partial<RawFix> | null, number | null][] = [
    [{ speedMps: -1 }, null],
    [{ speedAccuracyMps: -1 }, null],
    [{ speedAccuracyMps: 12 }, null],
    [{ accuracyM: 80 }, null],
    [{ accuracyM: -1 }, null],
    [null, null],
    [{ speedMps: 0 }, 0],
  ];
  for (const [fix, expected] of cases) {
    const c = phone(60, (s) => (s > 20 && s <= 40 ? { fix } : {})),
      name = JSON.stringify(fix);
    assert.equal(c.speed[c.s.indexOf(30)], expected, name);
    assert.equal(
      viewCurves(c, 0, 60).speed.length,
      expected === null ? 2 : 1,
      name,
    );
    // Height goes on: air pressure needs no satellites once the level is known.
    assert.ok(c.altitude[c.s.indexOf(30)] !== null, name);
  }
});
test("without any height from GPS there is no height", () => {
  const c = phone(30, () => ({ fix: null }));
  assert.equal(c.level, false);
  assert.ok(c.altitude.every((v) => v === null));
  assert.deepEqual(viewCurves(c, 0, 30).altitude, []);
});
test("a view of a ski day keeps every lowest and highest value", () => {
  const parts: Uint8Array[] = [];
  writeSyntheticDay(DEMO_DAY.slice(0, 12), 3, (b) => parts.push(b), [
    [1180, 1330],
  ]);
  const recording = read(join(parts))!,
    { curves: c } = summarise(recording),
    end = recording.durationUs / 1e6;
  assert.ok(Math.max(...c.speed.map((v) => v ?? 0)) > 20);
  for (const [from, to] of [
    [0, end],
    [700, 1900],
    [1100, 1400],
  ] as const) {
    const v = viewCurves(c, from, to),
      rows = c.s.flatMap((s, i) => (s >= from && s < to ? [i] : [])),
      values = (key: "speed" | "altitude" | "pushMax" | "turnMax") =>
        rows.flatMap((i) => c[key][i] ?? []);
    for (const key of ["speed", "altitude"] as const) {
      const drawn = v[key].flat().map((p) => p[1]);
      assert.equal(Math.max(...drawn), Math.max(...values(key)));
      assert.equal(Math.min(...drawn), Math.min(...values(key)));
      assert.ok(drawn.length <= 3 * v.steps.length + 20);
      for (const piece of v[key])
        assert.ok(piece[0]![0] >= 1329 || piece.at(-1)![0] <= 1180);
    }
    for (const key of ["pushMax", "turnMax"] as const)
      assert.equal(
        Math.max(...v.steps.map((s) => s[key] ?? 0)),
        Math.max(...values(key)),
      );
  }
});
