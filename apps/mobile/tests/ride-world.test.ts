import assert from "node:assert/strict";
import test from "node:test";
import { buildLand, meshOf } from "@snowmate/ride-track";
import { demoDay } from "../src/features/coach/day/model";
import { loadMessage } from "../src/features/coach/replay/model";
import { paceKeeper } from "../src/features/coach/replay/page/pace";
import { buildRide } from "../src/features/coach/replay/page/ride";
import {
  blend,
  buildView,
  eyeOf,
  turnTo,
  wholeRun,
} from "../src/features/coach/replay/page/view";
import { LEVELS, plan } from "../src/features/coach/replay/page/world";
const load = loadMessage(demoDay, 1, false, "dawn", "ride-20270105-093000");
assert.ok(load.type === "load");
const { runs, seed } = load;
/** A run on the land made from the whole day, as a recording gets it. */
const worlds = [3, 6, 7].map((number) => {
  const { run, lat, lon, tracks, own } = plan(runs, number),
    ride = buildRide(own.pieces, run.air),
    mesh = meshOf(
      buildLand(tracks, { seed, lat, lon }),
      own.pieces.map((p) => p.map((q) => [q.x, q.z] as const)),
    );
  return { number, run, own, ride, mesh };
});
test("the rider leaves the snow only while the phone measured time in the air", () => {
  let flown = 0;
  for (const { ride, run } of worlds)
    for (const piece of ride.pieces)
      for (let t = piece.from; t <= piece.to; t += 1 / 30)
        if (piece.at(t).lift > 0) {
          flown++;
          assert.ok(
            run.air.some(([a, b]) => t >= a - 0.01 && t <= b + 0.01),
            String(t),
          );
        }
  assert.ok(flown > 0);
});
test("the calm way of the rider stays with the measured track, all of it", () => {
  for (const { own, ride, number } of worlds)
    for (const p of own.pieces.flat()) {
      const m = ride.pieceAt(p.s)?.at(p.s);
      assert.ok(m, `run ${number}: nothing at ${p.s} s`);
      if (p.moving)
        assert.ok(
          Math.hypot(m.x - p.x, m.z - p.z) < 3,
          `run ${number} at ${p.s} s: ${Math.hypot(m.x - p.x, m.z - p.z)}`,
        );
    }
});
test("the camera never shakes and never goes into the ground, on whole runs", () => {
  for (const { ride, mesh, number } of worlds)
    for (const piece of ride.pieces) {
      const view = buildView(piece, mesh),
        times = Array.from(
          { length: Math.floor((piece.to - piece.from) * 30) },
          (_, i) => piece.from + i / 30,
        );
      for (const camera of ["third", "first"] as const) {
        const path = times.map((t) => {
          const shot = view(t, camera, false),
            eye = eyeOf(shot);
          assert.ok(
            eye[1] - mesh.surface(eye[0], eye[2]) > 1,
            `${camera} ${number} ${t}`,
          );
          assert.ok(Math.abs(shot.tilt) < 0.1);
          return eye;
        });
        for (let i = 2; i < path.length; i++) {
          const t = times[i]!;
          if (piece.jumps.some(([a, b]) => t > a - 0.1 && t < b + 0.1))
            continue;
          const change = [0, 1, 2].map(
            (k) =>
              (path[i]![k]! - 2 * path[i - 1]![k]! + path[i - 2]![k]!) * 900,
          );
          assert.ok(
            Math.hypot(...change) < 14,
            `${camera} run ${number} ${t}: ${Math.hypot(...change)}`,
          );
        }
      }
      // Reduced motion never tilts the horizon.
      assert.ok(times.every((t) => view(t, "third", true).tilt === 0));
    }
});
test("from above the whole run is in the picture, and flights take the short way", () => {
  const { own, mesh } = worlds[0]!,
    points = own.pieces.flat(),
    shot = wholeRun(points, mesh.surface, 0, [393, 440]),
    metres = 2 * shot.distance * Math.tan((shot.lens * Math.PI) / 360),
    [x, , z] = shot.look;
  for (const p of points) {
    assert.ok(Math.abs(p.z - z) < metres / 2);
    assert.ok(Math.abs(p.x - x) < (metres / 2) * (393 / 440));
  }
  assert.ok(Math.abs(turnTo(3, -3, 1) - (2 * Math.PI - 3)) < 1e-9);
  assert.deepEqual(blend(shot, shot, 0.5).look, shot.look);
});
test("a slow device leaves things out step by step and never brings them back", () => {
  const changes: number[] = [],
    keeper = paceKeeper(LEVELS.length, (l) => changes.push(l)),
    play = (ms: number, count: number) => {
      for (let i = 0; i < count; i++) keeper.frame(ms);
    };
  play(16.7, 600);
  assert.deepEqual(changes, []);
  // Low Power Mode allows exactly 30 pictures a second. That is not slowness.
  play(33.3, 600);
  assert.deepEqual(changes, []);
  play(28, 60);
  assert.deepEqual(changes, [1]);
  play(16.7, 600);
  assert.deepEqual(changes, [1]);
  play(120, 600);
  assert.deepEqual(changes, [1, 2, 3]);
  // Fewer trees and flakes and smaller shadows. The ride is not in the list.
  for (let i = 1; i < LEVELS.length; i++)
    for (const key of ["trees", "flakes", "shadow", "reachM", "ratio"] as const)
      assert.ok(LEVELS[i]![key] <= LEVELS[i - 1]![key]);
  assert.deepEqual(Object.keys(LEVELS[0]).sort(), [
    "flakes",
    "ratio",
    "reachM",
    "shadow",
    "trees",
  ]);
});
