import assert from "node:assert/strict";
import test from "node:test";
import { mapForPicture, type RunSegment } from "@snowmate/ride-track";
import {
  achievements,
  bestRun,
  dayRideCard,
  demoDay,
  flatten,
  runAt,
  runsOf,
  scoreColor,
} from "../src/features/coach/day/model";
test("the bundled day is generated and shows every case the overview explains", () => {
  assert.equal(demoDay.origin, "synthetic");
  const runs = runsOf(demoDay);
  assert.equal(runs.length, 10);
  assert.ok(runs.every((r) => r.score.demo));
  assert.ok(runs.some((r) => r.possibleFalls.length));
  assert.ok(runs.some((r) => r.gaps.length && r.track.length > 1));
});
test("the ride card holds five numbers the database accepts, and nothing else", () => {
  const card = dayRideCard(demoDay);
  assert.deepEqual(Object.keys(card).sort(), [
    "minutes",
    "runs",
    "source",
    "top_speed_kmh",
    "vertical_m",
  ]);
  assert.equal(card.source, "simulated");
  for (const [value, max] of [
    [card.runs, 200],
    [card.minutes, 1440],
    [card.vertical_m, 30_000],
    [card.top_speed_kmh, 200],
  ] as const)
    assert.ok(Number.isInteger(value) && value > 0 && value <= max);
});
test("going faster, farther or longer changes no achievement and no best run", () => {
  const harder = {
    ...demoDay,
    distanceM: demoDay.distanceM * 3,
    segments: demoDay.segments.map((s) =>
      s.kind === "run"
        ? {
            ...s,
            distanceM: s.distanceM * 3,
            averageMps: s.averageMps * 2,
            topMps: s.topMps * 2,
          }
        : s,
    ),
  };
  assert.deepEqual(achievements(harder), achievements(demoDay));
  assert.equal(bestRun(harder)?.number, bestRun(demoDay)?.number);
  // More of the same runs, without a rest in between, earns nothing either.
  const noRest = {
    ...demoDay,
    segments: demoDay.segments.slice(0, 4),
  };
  assert.equal(
    achievements(noRest).find((a) => a.id === "break")?.earned,
    false,
  );
});
test("a tap picks the nearest run, and nothing far from all of them", () => {
  const map = flatten(demoDay),
    target = map.runs[2]!,
    [x, y] = target.pieces[0]![40]!;
  assert.equal(runAt(map, x, y, 100), target.run.number);
  assert.equal(runAt(map, map.box.x - 5000, map.box.y, 100), null);
});
test("runs without a score have their own colour, and an empty day does not fail", () => {
  assert.notEqual(scoreColor(null), scoreColor(0));
  const empty = { ...demoDay, segments: [] as RunSegment[] };
  assert.equal(bestRun(empty), null);
  assert.equal(flatten(empty).runs.length, 0);
  assert.deepEqual(mapForPicture(empty), { runs: [] });
  assert.ok(achievements(empty).every((a) => !a.earned));
});
