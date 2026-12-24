import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyseDay,
  demoScorer,
  HIDDEN_RADIUS_M,
  localMap,
  mapForPicture,
  type RideDay,
  type RunSegment,
  type TrackPoint,
} from "../src/index";
import { DEMO_DAY, generateDay, type Step, type Truth } from "../src/synthetic";
const runsOf = (day: RideDay) =>
  day.segments.filter((s): s is RunSegment => s.kind === "run");
const liftsOf = (day: RideDay) => day.segments.filter((s) => s.kind === "lift");
/** Distance counted between two times. */
function counted(run: RunSegment, fromS: number, toS: number) {
  let sum = 0;
  for (const piece of run.track) {
    const map = localMap(piece[0]!.lat, piece[0]!.lon);
    piece.forEach((p, i) => {
      const q = piece[i - 1];
      if (!q?.moving || !p.moving) return;
      if (q.timestampUs < fromS * 1e6 || p.timestampUs > toS * 1e6) return;
      const [x, y] = map.toXY(p.lat, p.lon),
        [a, b] = map.toXY(q.lat, q.lon);
      sum += Math.hypot(x - a, y - b, p.altitudeM - q.altitudeM);
    });
  }
  return sum;
}
const LAP = (run: Partial<Extract<Step, { kind: "run" }>> = {}): Step[] => [
  { kind: "still", seconds: 60 },
  { kind: "lift", route: "larch" },
  { kind: "still", seconds: 30 },
  { kind: "run", route: "larch", speed: 8, ...run },
  { kind: "still", seconds: 60 },
];
const lap = (seed: number, run?: Parameters<typeof LAP>[0]) => {
  const { input, truth } = generateDay(LAP(run), seed);
  return { day: analyseDay(input), truth };
};
const near = (value: number, target: number, share: number, about: string) =>
  assert.ok(
    Math.abs(value / target - 1) <= share,
    `${about}: ${value.toFixed(0)} instead of ${target.toFixed(0)}`,
  );
/** Metres of signal lost inside a run are left out, so they are left out here too. */
const lostShare = (run: RunSegment) =>
  run.gaps.reduce((s, g) => s + (g.endUs - g.startUs) / 1e6, 0) /
  (run.movingS + run.gaps.reduce((s, g) => s + (g.endUs - g.startUs) / 1e6, 0));

test("the demo day meets the targets for ten different sets of sensor errors", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { input, truth } = generateDay(DEMO_DAY, seed),
      day = analyseDay(input),
      runs = runsOf(day);
    assert.ok(truth.runs.length >= 8);
    near(truth.distanceM, 30_000, 0.1, "length of the day");
    assert.equal(runs.length, truth.runs.length, `runs, seed ${seed}`);
    assert.equal(liftsOf(day).length, truth.lifts, `lifts, seed ${seed}`);
    // Against the full truth, including the metres hidden by the lost signal.
    near(day.distanceM, truth.distanceM, 0.03, `distance, seed ${seed}`);
    // Each run too: errors of different runs must not cancel out.
    runs.forEach((run, i) => {
      const real = truth.runs[i]!;
      near(
        run.distanceM,
        real.distanceM * (1 - lostShare(run)),
        0.04,
        `run ${i + 1}, seed ${seed}`,
      );
      near(run.dropM, real.dropM, 0.03, `drop ${i + 1}, seed ${seed}`);
      near(run.topMps, real.topMps, 0.12, `top speed ${i + 1}, seed ${seed}`);
      const [rest] = real.rests;
      if (rest) {
        assert.ok(rest[1] - rest[0] >= 600);
        const added = counted(run, rest[0], rest[1]);
        assert.ok(added <= 20, `standing added ${added} m, seed ${seed}`);
      }
      assert.equal(
        run.possibleFalls.length,
        real.falls.length,
        `falls in run ${i + 1}, seed ${seed}`,
      );
      real.falls.forEach((t, n) =>
        assert.ok(Math.abs(run.possibleFalls[n]!.timestampUs / 1e6 - t) < 3),
      );
    });
  }
});
test("ten minutes of standing alone are no run and no distance", () => {
  for (const extra of [
    { drift: 25 },
    { drift: 25, fidget: true },
    { indoor: true, fidget: true, drift: 20 },
    { dropPhone: true },
  ])
    for (let seed = 1; seed <= 5; seed++) {
      const { input } = generateDay(
        [{ kind: "still", seconds: 600, ...extra }],
        seed,
      );
      const day = analyseDay(input);
      assert.equal(day.distanceM, 0);
      assert.deepEqual(day.segments, []);
    }
});
test("a lift ride and a walk add no distance, and a stopped lift stays one lift", () => {
  const { input } = generateDay(
    [
      { kind: "still", seconds: 60 },
      { kind: "lift", route: "ridge", stopS: 120 },
      { kind: "still", seconds: 60 },
      { kind: "lift", route: "ridge", down: true },
      { kind: "walk", metres: 300 },
      { kind: "walk", metres: 300, up: 60 },
      { kind: "still", seconds: 60 },
    ],
    3,
  );
  const day = analyseDay(input);
  assert.equal(day.distanceM, 0);
  assert.deepEqual(
    liftsOf(day).map((l) => l.kind === "lift" && l.direction),
    ["up", "down"],
  );
});
test("lost signal is marked, not filled in", () => {
  const { day, truth } = lap(4, { gap: [0.4, 60] });
  const [run] = runsOf(day);
  assert.equal(run!.gaps.length, 1);
  assert.equal(run!.track.length, 2);
  const [gap] = run!.gaps;
  assert.ok((gap!.endUs - gap!.startUs) / 1e6 >= 58);
  for (const p of run!.track.flat())
    assert.ok(p.timestampUs <= gap!.startUs || p.timestampUs >= gap!.endUs);
  assert.ok(run!.distanceM < truth.distanceM * 0.9);
  assert.ok(run!.confidence < lapConfidence());
});
const lapConfidence = () => runsOf(lap(4).day)[0]!.confidence;
test("jumps, hard stops and a dropped phone are not called falls", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { day } = lap(seed, { jumpAt: 0.3, hardStopAt: 0.7 });
    const [run] = runsOf(day);
    assert.deepEqual(run!.possibleFalls, []);
    assert.equal(run!.actions.filter((a) => a.action === "air").length, 1);
  }
});
test("missing sensors lower the confidence but keep the number of runs", () => {
  const full = analyseDay(generateDay(DEMO_DAY, 2).input);
  for (const missing of [
    { pressure: false },
    { motion: false },
    { pressure: false, motion: false },
  ]) {
    const { input, truth } = generateDay(DEMO_DAY, 2, missing),
      day = analyseDay(input);
    assert.equal(
      runsOf(day).length,
      truth.runs.length,
      JSON.stringify(missing),
    );
    if (missing.motion === false) {
      assert.ok(runsOf(day)[0]!.confidence < runsOf(full)[0]!.confidence);
      assert.equal(runsOf(day)[0]!.score.value, null);
    }
  }
});
test("speed never raises a score, and a model can replace the demo rules", () => {
  const { input } = generateDay(LAP(), 5);
  let seen: string[] = [];
  const day = analyseDay(input, {
    id: "future-model",
    demo: false,
    score: (features) => {
      seen = Object.keys(features).sort();
      return 42;
    },
  });
  assert.deepEqual(seen, ["balance", "flow", "rhythm", "turns"]);
  assert.deepEqual(runsOf(day)[0]!.score, {
    value: 42,
    scorer: "future-model",
    demo: false,
  });
  assert.equal(demoScorer.demo, true);
  assert.equal(
    demoScorer.score({ turns: 5, rhythm: 1, balance: 1, flow: 1 }),
    null,
  );
});
test("broken input does not throw or invent a ride", () => {
  const empty = {
    origin: "synthetic" as const,
    gps: [],
    pressure: [],
    motion: [],
  };
  assert.deepEqual(analyseDay(empty).segments, []);
  const { input, truth } = generateDay(LAP(), 6),
    bad = { lat: NaN, lon: 0, accuracyM: 5, altitudeM: 0 },
    gps = input.gps.flatMap((f, i) =>
      i % 50 === 7
        ? [
            f,
            { ...f, ...bad, timestampUs: f.timestampUs + 1 },
            // A jump of 5 km, and a fix out of order
            { ...f, lat: f.lat + 0.045, timestampUs: f.timestampUs + 2 },
            { ...f, timestampUs: f.timestampUs - 5e6 },
          ]
        : [f],
    );
  const day = analyseDay({ ...input, gps });
  assert.equal(runsOf(day).length, 1);
  near(day.distanceM, truth.distanceM, 0.04, "distance");
});
test("works in the south, across the date line", () => {
  const { input, truth } = generateDay(
    LAP(),
    7,
    {},
    { lat: -45, lon: 179.999 },
  );
  const day = analyseDay(input);
  near(day.distanceM, truth.distanceM, 0.03, "distance");
  const lons = day.segments.flatMap((s) => s.track.flat().map((p) => p.lon));
  assert.ok(lons.every((l) => l >= -180 && l <= 180));
});
test("a map picture hides both ends of the day and holds no time or place", () => {
  const { input } = generateDay(DEMO_DAY, 1),
    day = analyseDay(input),
    picture = mapForPicture(day),
    points: TrackPoint[] = day.segments.flatMap((s) => s.track.flat()),
    ends = [points[0]!, points.at(-1)!],
    shown = picture.runs.flat(2);
  assert.ok(shown.length > 500);
  assert.ok(shown.every((p) => p.length === 2 && p.every(Number.isInteger)));
  // Same piece lengths as the points outside a circle at least as big as promised.
  const map = localMap(ends[0]!.lat, ends[0]!.lon);
  const outside = runsOf(day)
    .flatMap((r) => r.track.flat())
    .filter((p) =>
      ends.every((e) => {
        const [x, y] = map.toXY(p.lat, p.lon),
          [a, b] = map.toXY(e.lat, e.lon);
        return Math.hypot(x - a, y - b) >= HIDDEN_RADIUS_M;
      }),
    );
  assert.ok(shown.length <= outside.length);
  // Every end is cut, not only the first and last run: riders return to the base.
  const [ex, ey] = [0, 1].map((k) => Math.min(...shown.map((p) => p[k]!)));
  assert.deepEqual([ex, ey], [0, 0]);
  assert.deepEqual(mapForPicture(day), picture);
  assert.deepEqual(mapForPicture({ ...day, segments: [] }), { runs: [] });
});
export type { Truth };
