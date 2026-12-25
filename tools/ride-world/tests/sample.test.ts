import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildSample } from "../build";
import { CLIP, clipData } from "../src/data";
import { buildGround, CLEAR_M, distanceTo, plantTrees } from "../src/ground";
import { STYLES } from "../src/looks";
import { buildRide } from "../src/ride";
import { buildView } from "../src/view";
const clip = clipData(),
  ground = buildGround(clip),
  ride = buildRide(clip),
  view = buildView(ride, ground),
  times = Array.from({ length: CLIP.seconds * 60 + 1 }, (_, i) => i / 60);
test("the clip lasts 15 seconds and has turns to both sides and a measured jump", () => {
  assert.equal(clip.seconds, 15);
  const sides = times.map((t) => ride.at(t).side);
  assert.ok(Math.max(...sides) > 1.6 && Math.min(...sides) < -1.6);
  assert.ok(
    clip.air.length === 1 && clip.air[0]![0] > 0 && clip.air[0]![1] < 15,
  );
  // The rider leaves the snow only while the phone measured time in the air.
  for (const t of times)
    if (ride.at(t).lift > 0)
      assert.ok(
        clip.air.some(([a, b]) => t > a && t < b),
        String(t),
      );
});
test("the smoothed ride stays with the measured track", () => {
  for (const [x, z, , t] of clip.track)
    if (t >= 0 && t <= 15) {
      const m = ride.at(t);
      assert.ok(Math.hypot(m.x - x, m.z - z) < 2.5, `${t}`);
    }
});
test("the snow lies at the height of the track", () => {
  for (const [x, z, y, t] of clip.track)
    if (t >= -10 && t <= 25)
      assert.ok(
        Math.abs(ground.surface(x, z) - y) < 1,
        `${t}: ${ground.surface(x, z) - y}`,
      );
  // What is drawn and what is looked up is one surface.
  for (let k = 0; k < ground.trackM.length; k += 7)
    if (ground.trackM[k]! < 40) {
      const [x, y, z] = ground.xyz.slice(k * 3, k * 3 + 3);
      assert.ok(Math.abs(ground.surface(x!, z!) - y!) < 0.02);
    }
});
test("the land is the same every time and no tree stands on a track", () => {
  assert.deepEqual(buildGround(clip).xyz, ground.xyz);
  const trees = plantTrees(clip, ground);
  assert.deepEqual(plantTrees(clip, ground), trees);
  assert.ok(trees.length > 1000);
  const toAny = distanceTo([
    clip.track.map(([x, z]) => [x, z] as [number, number]),
    ...clip.others.filter((l) => l.length > 1),
  ]);
  for (const t of trees) assert.ok(toAny(t.x, t.z) >= CLEAR_M - 0.01);
});
test("the camera never shakes and never goes into the ground", () => {
  for (const camera of ["third", "first"] as const) {
    const path = times.map((t) => view(t, camera, false));
    path.forEach(({ eye, tilt }) => {
      assert.ok(eye[1] - ground.surface(eye[0], eye[2]) > 1.1, camera);
      assert.ok(Math.abs(tilt) < 0.1);
    });
    // Change of speed from picture to picture, in metres per second squared
    for (let i = 2; i < path.length; i++) {
      const change = [0, 1, 2].map(
        (k) =>
          (path[i]!.eye[k]! - 2 * path[i - 1]!.eye[k]! + path[i - 2]!.eye[k]!) *
          3600,
      );
      const inAir = clip.air.some(
        ([a, b]) => times[i]! > a - 0.05 && times[i]! < b + 0.05,
      );
      if (!inAir)
        assert.ok(Math.hypot(...change) < 9, `${camera} ${times[i]} ${change}`);
    }
  }
  assert.ok(times.every((t) => view(t, "third", true).tilt === 0));
});
test("texts and buttons can be read", () => {
  const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    },
    contrast = (a: string, b: string) => {
      const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    };
  for (const on of ["#c81866", "#c02a5c", "#b5128a"])
    assert.ok(contrast("#ffffff", on) >= 4.5, on);
  // Colour-blind riders can tell the sides apart by brightness, too.
  for (const s of Object.values(STYLES))
    assert.ok(
      contrast(s.left, s.right) >= 1.8,
      `${s.label} ${contrast(s.left, s.right)}`,
    );
});
test("both pages are closed: only their own scripts, no connection", async () => {
  const pages = await buildSample();
  for (const [name, html] of Object.entries(pages)) {
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
    assert.match(policy, /default-src 'none'/);
    assert.match(policy, /connect-src 'none'/);
    assert.doesNotMatch(policy, /https?:|\*|unsafe-eval/);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, name === "index.html" ? 1 : 2);
    for (const [, code] of scripts)
      assert.ok(
        policy.includes(createHash("sha256").update(code!).digest("base64")),
      );
    const markup = html.replace(
      /<script>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,
      "",
    );
    assert.doesNotMatch(markup, /<(script|link|img|iframe|base)\b/);
    assert.match(markup, /SIMULATED/);
    assert.match(
      html,
      name === "index.html" ? /three\.js authors/ : /MapLibre contributors/,
    );
  }
});
