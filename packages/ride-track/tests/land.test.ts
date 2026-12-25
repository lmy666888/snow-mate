import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyseDay,
  buildLand,
  CLEAR_M,
  fuseAltitude,
  gridElevation,
  landTracks,
  localMap,
  lookFor,
  meshOf,
  nearLines,
  plantTrees,
  sunAt,
  TRUST,
  type LandPoint,
  type LandTrack,
  type RunSegment,
} from "../src/index";
import { altitudeOf, pressureAt } from "../src/geo";
import { DEMO_DAY, generateDay, ORIGIN, random } from "../src/synthetic";
const runsOf = (input: Parameters<typeof analyseDay>[0]) =>
    analyseDay(input).segments.filter((s): s is RunSegment => s.kind === "run"),
  runs = runsOf(generateDay(DEMO_DAY, 2).input),
  tracks = landTracks(runs, ORIGIN.lat, ORIGIN.lon),
  land = buildLand(tracks, { seed: 5 }),
  xz = (t: LandTrack) => t.pieces.map((p) => p.map((q) => [q.x, q.z] as const)),
  quantile = (list: number[], q: number) =>
    list.sort((a, b) => a - b)[Math.floor(q * (list.length - 1))]!;
/** A straight ride: from x, z along dx, dz, one metre of time per point. */
const straight = (
  [x, z]: [number, number],
  [dx, dz]: [number, number],
  count: number,
  y: (i: number) => number,
): LandPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    x: x + dx * i,
    z: z + dz * i,
    y: y(i),
    s: i,
    moving: true,
  }));

test("height: quick changes come from pressure, the level slowly from GPS", () => {
  const r = random(3),
    truth = (s: number) =>
      2000 + (s > 3600 && s < 3720 ? (s - 3600) * -2 : s >= 3720 ? -240 : 0),
    // The weather lowers the pressure by 6 hPa in three hours: about 60 m.
    weather = (s: number) => (-6 * s) / 10_800;
  let wander = 0;
  const seconds = Array.from({ length: 10_800 }, (_, s) => s),
    pressure = seconds.map((s) => ({
      timestampUs: s * 1e6,
      hPa: pressureAt(truth(s)) + weather(s) + r.normal() * 0.02,
    })),
    gps = seconds.map((s) => {
      wander = wander * 0.975 + r.normal() * 1.4;
      return {
        timestampUs: s * 1e6,
        lat: 45,
        lon: -150,
        accuracyM: 5,
        altitudeM: truth(s) + wander + r.normal() * 2,
      };
    });
  const both = fuseAltitude(gps, pressure),
    off = both.t.map((s, i) => Math.abs(both.z[i]! - truth(s)));
  assert.equal(both.source, "pressure");
  assert.ok(quantile([...off], 0.95) < 6, `${quantile([...off], 0.95)}`);
  // Pressure alone would be far off by now.
  assert.ok(altitudeOf(pressure.at(-1)!.hPa) - truth(10_799) > 40);
  // The descent keeps its shape: 240 m in two minutes.
  assert.ok(Math.abs(both.z[3590]! - both.z[3730]! - 240) < 4);
  assert.ok(both.trust.every((v) => v === TRUST.fused));
  const alone = fuseAltitude(gps, []);
  assert.equal(alone.source, "gps");
  assert.ok(alone.trust.every((v) => v === TRUST.gps && v < TRUST.fused));
  assert.equal(fuseAltitude([], []).source, "none");
});
test("a run without air pressure says that its heights are less certain", () => {
  const less = runsOf(generateDay(DEMO_DAY, 2, { pressure: false }).input);
  assert.ok(runs.every((r) => r.altitudeConfidence === TRUST.fused));
  assert.ok(
    less.length && less.every((r) => r.altitudeConfidence === TRUST.gps),
  );
});
test("the snow lies at the measured height of every run", () => {
  for (const t of tracks) {
    const { height } = buildLand([t], { seed: 5 }),
      misses = t.pieces
        .flat()
        .filter((p) => p.moving)
        .map((p) => Math.abs(height(p.x, p.z) - p.y));
    assert.ok(quantile(misses, 0.95) < 0.6, `${quantile(misses, 0.95)}`);
    assert.ok(quantile(misses, 1) < 2.5, `${quantile(misses, 1)}`);
  }
  // Together, too, wherever no other run claims something else near by.
  const all = tracks.flatMap((t) =>
    t.pieces.flat().filter((p) => p.moving && p.y > 1450),
  );
  assert.ok(land.conflicts.largestM > 20);
  assert.ok(
    quantile(
      all.map((p) => Math.abs(land.height(p.x, p.z) - p.y)),
      0.5,
    ) < 0.6,
  );
});
test("many runs on one real slope, each with its own error, give one calm slope", () => {
  const r = random(8),
    slope = (x: number, z: number) =>
      2400 - 0.28 * z + 0.06 * x + 9 * Math.sin(z / 130) + 5 * Math.cos(x / 90);
  const laps = Array.from({ length: 9 }, (_, n): LandTrack => {
    const off = r.normal() * 1.5,
      side = r.normal() * 25;
    return {
      trust: 0.9,
      pieces: [
        Array.from({ length: 260 }, (_, s) => {
          const z = s * 7,
            x = side + 45 * Math.sin(z / 260 + n) + 5 * Math.sin(s / 2);
          return {
            x,
            z,
            y: slope(x, z) + off + r.normal() * 0.3,
            s,
            moving: true,
          };
        }),
      ],
    };
  });
  const { height } = buildLand(laps),
    path = laps[4]!.pieces[0]!,
    misses = laps.flatMap((l) =>
      l.pieces[0]!.map((p) => Math.abs(height(p.x, p.z) - slope(p.x, p.z))),
    );
  assert.ok(quantile(misses, 0.95) < 3.5, `${quantile(misses, 0.95)}`);
  // No bumps on the way that nobody measured
  for (let i = 2; i < path.length - 2; i++) {
    const [a, b] = [path[i - 1]!, path[i]!],
      change =
        height(b.x, b.z) -
        height(a.x, a.z) -
        (slope(b.x, b.z) - slope(a.x, a.z));
    assert.ok(Math.abs(change) < 1.3, `${change}`);
  }
});
test("what is drawn is what carries the rider, for every run", () => {
  for (const t of [tracks[2]!, tracks[6]!]) {
    const mesh = meshOf(land, xz(t));
    for (const p of t.pieces.flat())
      assert.ok(
        Math.abs(mesh.surface(p.x, p.z) + mesh.baseM - land.height(p.x, p.z)) <
          0.6,
      );
    let checked = 0;
    for (let k = 0; k < mesh.trackM.length; k += 5)
      if (mesh.trackM[k]! < 40) {
        const [x, y, z] = mesh.xyz.subarray(k * 3, k * 3 + 3);
        assert.ok(Math.abs(mesh.surface(x!, z!) - y!) < 0.05);
        checked++;
      }
    assert.ok(checked > 1000);
  }
});
test("the net has no holes and no triangle is turned over", () => {
  const { xyz, index } = meshOf(land, xz(tracks[2]!)),
    sides = new Map<string, number>();
  let rim = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!],
      at = (k: number, n: number) => xyz[k * 3 + n]!,
      area =
        (at(b, 0) - at(a, 0)) * (at(c, 2) - at(a, 2)) -
        (at(b, 2) - at(a, 2)) * (at(c, 0) - at(a, 0));
    // Seen from above all go round the same way.
    assert.ok(area < 0, `triangle ${i / 3}`);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = p! < q! ? `${p},${q}` : `${q},${p}`;
      sides.set(key, (sides.get(key) ?? 0) + 1);
    }
  }
  for (const n of sides.values()) {
    assert.ok(n === 1 || n === 2);
    if (n === 1) rim++;
  }
  // Only the rim of the square has sides with one triangle.
  assert.ok(rim < 300, `${rim}`);
});
test("a triangle is never longer than its distance to the run allows", () => {
  // The finest net is where sides once were cut at a corner far away.
  for (const fineM of [2.4, 3.1, 4])
    for (const n of [2, 6]) {
      const { xyz, index } = meshOf(land, xz(tracks[n]!), { fineM }),
        own = nearLines(xz(tracks[n]!));
      for (let i = 0; i < index.length; i++) {
        const j = i % 3 === 2 ? i - 2 : i + 1,
          [a, b] = [index[i]! * 3, index[j]! * 3],
          long = Math.hypot(xyz[a]! - xyz[b]!, xyz[a + 2]! - xyz[b + 2]!);
        assert.ok(
          long < 12 + 0.45 * own(xyz[a]!, xyz[a + 2]!).d,
          `${long} m with ${fineM} m in run ${n + 1}`,
        );
      }
    }
});
test("the slope follows the way down and stays level to the sides", () => {
  const { height } = buildLand([
    {
      trust: 0.9,
      pieces: [straight([0, 0], [0, 6], 100, (i) => 2000 - 1.8 * i)],
    },
  ]);
  const down = (height(0, 330) - height(0, 270)) / 60,
    across = (height(9, 300) - height(-9, 300)) / 18;
  assert.ok(Math.abs(down + 0.3) < 0.03, `${down}`);
  assert.ok(Math.abs(across) < 0.03, `${across}`);
  // A second run beside the first shows that the land falls to that side.
  const two = buildLand([
    {
      trust: 0.9,
      pieces: [straight([0, 0], [0, 6], 100, (i) => 2000 - 1.8 * i)],
    },
    {
      trust: 0.9,
      pieces: [straight([25, 0], [0, 6], 100, (i) => 1995 - 1.8 * i)],
    },
  ]);
  const side = (two.height(12, 300) - two.height(0, 300)) / 12;
  assert.ok(side < -0.1 && side > -0.3, `${side}`);
});
test("where runs cross, different heights are joined without a step", () => {
  // The second run crosses in the middle and claims to be 14 m higher.
  const make = (trust: number) =>
    buildLand([
      { trust: 0.9, pieces: [straight([0, -300], [0, 6], 100, () => 2000)] },
      { trust, pieces: [straight([-300, 0], [6, 0], 100, () => 2014)] },
    ]);
  const { height, conflicts } = make(0.9);
  assert.ok(conflicts.places > 0 && Math.abs(conflicts.largestM - 14) < 1);
  for (const [dx, dz] of [
    [1, 0],
    [0, 1],
  ] as const)
    for (let m = -290; m < 290; m += 2) {
      const change = Math.abs(
        height(dx * (m + 2), dz * (m + 2)) - height(dx * m, dz * m),
      );
      assert.ok(change / 2 < 0.3, `${change / 2} at ${m}`);
    }
  // Both give way by the same amount, or the less certain one gives way more.
  assert.ok(Math.abs(height(0, 0) - 2007) < 1.5, `${height(0, 0)}`);
  assert.ok(make(0.3).height(0, 0) < height(0, 0) - 1);
  // Far from the crossing both keep what was measured.
  assert.ok(Math.abs(height(0, -280) - 2000) < 1.5);
  assert.ok(Math.abs(height(-280, 0) - 2014) < 1.5);
});
test("the same day always gives the same land, another seed another one", () => {
  const again = buildLand(tracks, { seed: 5 }),
    other = buildLand(tracks, { seed: 6 }),
    line = xz(tracks[2]!);
  assert.deepEqual(meshOf(again, line).xyz, meshOf(land, line).xyz);
  assert.deepEqual(plantTrees(again, line), plantTrees(land, line));
  assert.notEqual(other.height(900, 900), land.height(900, 900));
  // The seed never changes what was measured.
  const p = tracks[2]!.pieces[0]![100]!;
  assert.ok(Math.abs(other.height(p.x, p.z) - land.height(p.x, p.z)) < 0.01);
});
test("no tree stands on any track of the day", () => {
  const all = nearLines(tracks.flatMap(xz));
  for (const t of [tracks[2]!, tracks[9]!]) {
    const trees = plantTrees(land, xz(t));
    assert.ok(trees.length > 1500 && trees.length <= 7000, `${trees.length}`);
    for (const { x, z } of trees) assert.ok(all(x, z).d >= CLEAR_M - 0.01);
  }
});
test("only snow on a track counts as measured, never the way through a gap", () => {
  const broken = runs.find((r) => r.gaps.length)!,
    t = tracks[runs.indexOf(broken)]!,
    alone = buildLand([t]),
    [a, b] = [t.pieces[0]!.at(-1)!, t.pieces[1]![0]!];
  assert.equal(alone.kind(a.x, a.z), "measured");
  assert.equal(alone.kind((a.x + b.x) / 2, (a.z + b.z) / 2), "generated");
  assert.equal(alone.kind(a.x + 500, a.z), "generated");
  const areas = land.areas(20);
  assert.equal(areas.kinds.length, areas.columns * areas.rows);
  assert.ok(
    areas.measured > 0.005 && areas.measured < 0.3,
    `${areas.measured}`,
  );
});
test("a real elevation model can take the place of the made-up land", () => {
  const map = localMap(ORIGIN.lat, ORIGIN.lon),
    [lat, lon] = map.toLatLon(-4000, -4000),
    size = 81,
    grid = {
      lat,
      lon,
      cellM: 100,
      size,
      heights: Array.from(
        { length: size * size },
        (_, i) => 1000 + (i % size) * 10,
      ),
    };
  const known = buildLand(
    [{ trust: 0.9, pieces: [straight([0, 0], [0, 6], 60, () => 1403)] }],
    { ...ORIGIN, elevation: gridElevation(grid, "measured") },
  );
  // On the track the ride counts, far from it the model does. Nothing is added.
  assert.ok(Math.abs(known.height(0, 180) - 1403) < 0.5);
  assert.ok(Math.abs(known.height(2050, 1000) - 1605) < 1);
  assert.equal(known.kind(2050, 1000), "measured");
  const mesh = meshOf(known, [
    [
      [0, 0],
      [0, 354],
    ],
  ]);
  assert.ok(Math.abs(mesh.surface(0, 180) + mesh.baseM - 1403) < 0.5);
});
test("one point, a stand and a land without a track", () => {
  assert.throws(() => buildLand([]), /needs a track/);
  for (const count of [1, 3]) {
    const p = straight([0, 0], [0, 0], count, () => 1500),
      small = buildLand([{ trust: 0.4, pieces: [p] }]),
      mesh = meshOf(small, [p.map(({ x, z }) => [x, z])]);
    assert.ok(Math.abs(mesh.surface(0, 0) + mesh.baseM - 1500) < 0.5);
    assert.ok(mesh.xyz.every(Number.isFinite));
  }
});
test("the light follows the sun at the place and time of the ride", () => {
  // Sunrise and sunset of published almanacs, to a few minutes: Zurich, 21 June 2026
  // (05:29 to 21:26 local) and 21 December 2026 (08:10 to 16:37 local).
  const zurich = { lat: 47.37, lon: 8.54 };
  for (const time of [
    "2026-06-21T03:29Z",
    "2026-06-21T19:26Z",
    "2026-12-21T07:10Z",
    "2026-12-21T15:37Z",
  ]) {
    const { degrees } = sunAt(Date.parse(time), zurich.lat, zurich.lon);
    assert.ok(Math.abs(degrees + 0.83) < 0.7, `${time} ${degrees}`);
  }
  const look = (time: string, place = zurich) =>
    lookFor({ epochMs: Date.parse(time), place, phoneMinutes: null });
  // 5 January, local times one hour ahead of UTC
  for (const [time, wanted] of [
    ["05:00", "night"],
    ["08:30", "dawn"],
    ["09:30", "dawn"],
    ["12:30", "dawn"],
    ["14:30", "dawn"],
    ["15:50", "sunset"],
    ["16:45", "sunset"],
    ["18:30", "night"],
    ["21:00", "night"],
  ] as const)
    assert.equal(look(`2027-01-05T${time}+01:00`), wanted, time);
  // The same moment is evening in one place and morning in another.
  assert.equal(look("2027-01-05T23:30Z", { lat: 39.6, lon: -106.4 }), "sunset");
  assert.equal(look("2027-01-05T23:30Z", { lat: 42.8, lon: 140.7 }), "dawn");
  // Without a place the phone's clock is used, and without a clock nothing is claimed.
  const clock = (h: number) =>
    lookFor({ epochMs: null, place: null, phoneMinutes: h * 60 });
  assert.deepEqual([5, 10, 16, 20].map(clock), [
    "night",
    "dawn",
    "sunset",
    "night",
  ]);
  assert.equal(
    lookFor({ epochMs: null, place: null, phoneMinutes: null }),
    null,
  );
});
