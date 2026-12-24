import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { demoDay, runsOf } from "../src/features/coach/day/model";
import {
  HUD_ACTIONS,
  HUD_HINTS,
  loadMessage,
  mayOpen,
} from "../src/features/coach/replay/model";
import {
  readFromPage,
  readToPage,
  write,
} from "../src/features/coach/replay/messages";
import {
  endOf,
  gapEnd,
  placeAt,
  smooth,
  turnTo,
} from "../src/features/coach/replay/page/path";
import { heightOf } from "../src/features/coach/replay/page/terrain";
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
  const good = { v: 1, type: "seek", seconds: 5 };
  assert.ok(readToPage(JSON.stringify(good)));
  for (const bad of [
    { ...good, v: 2 },
    { ...good, v: undefined },
    { ...good, seconds: "5" },
    { ...good, seconds: -1 },
    { ...good, seconds: null },
    { ...good, extra: 1 },
    { v: 1, type: "rate", rate: 100 },
    { v: 1, type: "camera", camera: "drone" },
    { v: 1, type: "constructor" },
    { v: 1, type: "__proto__" },
    { v: 1, ...load, selected: 0 },
    { v: 1, ...load, terrain: { ...load.terrain, size: 127 } },
    {
      v: 1,
      ...load,
      runs: [{ ...load.runs[0], color: "url(https://example.test)" }],
    },
    { v: 1, ...load, runs: [{ ...load.runs[0], pieces: [[[200, 0, 0]]] }] },
    // Each side only understands its own direction.
    { v: 1, type: "ready" },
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
  assert.ok(readFromPage('{"v":1,"type":"tick","seconds":1,"playing":true}'));
  for (const bad of [
    '{"v":1,"type":"play"}',
    '{"v":1,"type":"tick","seconds":1}',
    '{"v":1,"type":"failed","reason":"<b>"}',
    '{"v":1,"type":"open","url":"https://example.test"}',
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
test("the packed page allows only its two scripts and no connection", () => {
  const { html } = JSON.parse(
    readFileSync("apps/mobile/src/generated/rideMap.json", "utf8"),
  ) as { html: string };
  const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'none'/);
  assert.doesNotMatch(policy, /https?:|\*|unsafe-eval/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  for (const [, code] of scripts)
    assert.ok(
      policy.includes(createHash("sha256").update(code!).digest("base64")),
    );
  const markup = html.replace(/<script>[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, "");
  assert.doesNotMatch(markup, /<(script|link|a|img|iframe|base)\b/);
  assert.doesNotMatch(html, /sourceMappingURL=/);
  // BSD-3-Clause asks for the notice in every copy.
  assert.match(html, /MapLibre contributors/);
});
test("the invented mountain fits the tracks", () => {
  const height = heightOf(load.terrain),
    off = runsOf(demoDay).flatMap((r) =>
      r.track.flat().map((p) => Math.abs(height(p.lon, p.lat) - p.altitudeM)),
    );
  off.sort((a, b) => a - b);
  assert.ok(off[Math.floor(off.length * 0.95)]! < 40, String(off.at(-1)));
});
test("the replay never shows a place where the signal was lost", () => {
  const run = load.runs[6]!,
    before = run.pieces[0]!.at(-1)![2],
    after = run.pieces[1]![0]![2],
    middle = (before + after) / 2;
  assert.ok(after - before > 5);
  assert.equal(placeAt(run, middle), null);
  assert.equal(gapEnd(run, middle), after);
  assert.equal(gapEnd(run, before - 1), null);
  assert.equal(smooth(run).length, run.pieces.length);
  for (let t = 0; t <= endOf(run); t += 0.5) {
    const p = placeAt(run, t);
    if (p) assert.ok([p.lon, p.lat, p.bearing].every(Number.isFinite));
  }
  assert.equal(turnTo(350, 10, 1), 370);
  assert.equal(turnTo(10, 350, 0.5), 0);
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
