import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gridElevation } from "@snowmate/ride-track";
import { demoDay, runsOf } from "../src/features/coach/day/model";
import {
  HUD_ACTIONS,
  HUD_HINTS,
  loadMessage,
  mayOpen,
  seedOf,
} from "../src/features/coach/replay/model";
import {
  readFromPage,
  readToPage,
  write,
} from "../src/features/coach/replay/messages";
import { buildRide } from "../src/features/coach/replay/page/ride";
import { plan } from "../src/features/coach/replay/page/world";
import en from "../src/i18n/en.json";
import zh from "../src/i18n/zh.json";
const load = loadMessage(demoDay, 7, false);
assert.ok(load.type === "load");
test("the whole demo day passes the page's own check, without a time of day", () => {
  assert.deepEqual(readToPage(write(load)), load);
  const start = String(runsOf(demoDay)[6]!.startUs);
  assert.ok(!write(load).includes(start));
  assert.ok(load.runs.every((r) => r.pieces[0]![0]![2] < 60));
});
test("messages with a wrong shape, version or range are dropped", () => {
  const good = { v: 2, type: "seek", seconds: 5 };
  assert.ok(readToPage(JSON.stringify(good)));
  for (const bad of [
    { ...good, v: 1 },
    { ...good, v: undefined },
    { ...good, seconds: "5" },
    { ...good, seconds: -1 },
    { ...good, seconds: null },
    { ...good, extra: 1 },
    { v: 2, type: "rate", rate: 100 },
    { v: 2, type: "camera", camera: "drone" },
    { v: 2, type: "constructor" },
    { v: 2, type: "__proto__" },
    { v: 2, ...load, selected: 0 },
    { v: 2, ...load, terrain: { ...load.terrain, size: 127 } },
    { v: 2, ...load, seed: -1 },
    { v: 2, ...load, look: "neon" },
    { v: 2, ...load, runs: [{ ...load.runs[0], trust: 2 }] },
    { v: 2, ...load, runs: [{ ...load.runs[0], air: [[1]] }] },
    { v: 2, type: "look", look: null },
    {
      v: 2,
      ...load,
      runs: [{ ...load.runs[0], color: "url(https://example.test)" }],
    },
    {
      v: 2,
      ...load,
      runs: [{ ...load.runs[0], pieces: [[[200, 0, 0, 0, 1]]] }],
    },
    // Each side only understands its own direction.
    { v: 2, type: "ready" },
    [],
    null,
    "play",
  ])
    assert.equal(
      readToPage(JSON.stringify(bad)),
      null,
      JSON.stringify(bad)?.slice(0, 80),
    );
  assert.equal(readToPage(good), null);
  assert.equal(readToPage("{"), null);
  assert.ok(readFromPage('{"v":2,"type":"tick","seconds":1,"playing":true}'));
  for (const bad of [
    '{"v":2,"type":"play"}',
    '{"v":2,"type":"tick","seconds":1}',
    '{"v":2,"type":"failed","reason":"<b>"}',
    '{"v":2,"type":"loaded"}',
    '{"v":2,"type":"quality","level":4}',
    '{"v":2,"type":"open","url":"https://example.test"}',
  ])
    assert.equal(readFromPage(bad), null);
});
test("the WebView may open the bundled page and nothing else", () => {
  assert.ok(mayOpen("about:blank"));
  for (const url of [
    "https://example.test",
    "http://127.0.0.1",
    "file:///etc/hosts",
    "javascript:alert(1)",
    "data:text/html,x",
    "about:blank#x",
    "tel:112",
    "",
  ])
    assert.equal(mayOpen(url), false, url);
});
test("the packed page allows only its own script and no connection", () => {
  const { html } = JSON.parse(
    readFileSync("apps/mobile/src/generated/rideMap.json", "utf8"),
  ) as { html: string };
  const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'none'/);
  assert.doesNotMatch(policy, /https?:|\*|unsafe-eval/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  for (const [, code] of scripts)
    assert.ok(
      policy.includes(createHash("sha256").update(code!).digest("base64")),
    );
  const markup = html.replace(
    /<script>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g,
    "",
  );
  assert.doesNotMatch(markup, /<(script|link|a|img|iframe|base)\b/);
  assert.doesNotMatch(html, /sourceMappingURL=/);
  // The MIT licence asks for the notice in every copy.
  assert.match(html, /three\.js authors/);
  assert.match(html, /Permission is hereby granted/);
});
test("the invented mountain fits the tracks", () => {
  const mountain = gridElevation(load.terrain!, "generated"),
    off = runsOf(demoDay).flatMap((r) =>
      r.track
        .flat()
        .map((p) => Math.abs(mountain.heightM(p.lat, p.lon) - p.altitudeM)),
    );
  off.sort((a, b) => a - b);
  assert.ok(off[Math.floor(off.length * 0.95)]! < 40, String(off.at(-1)));
});
test("a recording gets its own land and never the invented mountain", () => {
  const real = { ...demoDay, origin: "real_unverified" as const },
    id = "ride-20270105-093000",
    mine = loadMessage(real, 7, false, "dawn", id);
  assert.ok(mine.type === "load");
  assert.equal(mine.terrain, null);
  assert.equal(mine.seed, seedOf(id));
  assert.notEqual(mine.seed, seedOf("ride-20270106-093000"));
  assert.deepEqual(readToPage(write(mine)), mine);
  // The page does not learn when it was.
  assert.ok(!write(mine).includes("20270105"));
});
test("the replay never shows a place where the signal was lost", () => {
  const run = load.runs[6]!,
    before = run.pieces[0]!.at(-1)![2],
    after = run.pieces[1]![0]![2],
    middle = (before + after) / 2,
    ride = buildRide(plan(load.runs, 7).own.pieces, run.air);
  assert.ok(after - before > 5);
  assert.equal(ride.pieceAt(middle), null);
  assert.equal(ride.gapAt(middle)![1], after);
  assert.equal(ride.gapAt(before - 1), null);
  assert.equal(ride.pieces.length, run.pieces.length);
  for (let t = ride.from; t <= ride.to; t += 0.5) {
    const m = ride.pieceAt(t)?.at(t);
    if (m) assert.ok([m.x, m.z, m.dx, m.dz].every(Number.isFinite));
  }
});
test("every HUD text exists in both languages and none asks for speed", () => {
  for (const text of [
    ...Object.values(HUD_ACTIONS),
    ...Object.values(HUD_HINTS),
  ]) {
    assert.ok(text in en && text in zh, text);
    assert.doesNotMatch(text, /fast|speed up|quick/i);
  }
});
