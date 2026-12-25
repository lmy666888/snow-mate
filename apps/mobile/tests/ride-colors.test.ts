import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { colors, ride } from "../src/theme/tokens";
import { STYLES } from "../src/features/coach/replay/page/looks";
const channels = (hex: string) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  light = (rgb: number[]) => {
    const [r, g, b] = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  },
  ratio = (a: number[], b: number[]) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
  },
  contrast = (a: string, b: string) => ratio(channels(a), channels(b)),
  atLeast = (least: number, pairs: [string, string][]) =>
    pairs.forEach(([a, b]) =>
      assert.ok(contrast(a, b) >= least, `${a} on ${b}: ${contrast(a, b)}`),
    );
test("every text of the riding pages has a contrast of 4.5 or more", () => {
  const tints = [ride.rose, ride.lilac, ride.peach, ride.sky, ride.page];
  atLeast(4.5, [
    ...tints.flatMap((t): [string, string][] => [
      [colors.text, t],
      [ride.muted, t],
      [ride.warn, t],
    ]),
    // Headings and notes shared with the other pages
    [colors.accent, ride.page],
    [colors.muted, ride.page],
    [ride.light, ride.dusk],
    [ride.lightMuted, ride.dusk],
    [ride.light, ride.duskRaised],
    [ride.lightMuted, ride.duskRaised],
    [colors.ink, ride.fall],
    [colors.ink, ride.best],
    [colors.ink, colors.accent],
  ]);
});
test("words over the replay can be read on the brightest snow", () => {
  const alpha = parseInt(ride.glass.slice(7), 16) / 255,
    over = channels(ride.glass).map((c) => c * alpha + 255 * (1 - alpha));
  for (const text of [ride.light, ride.glow, colors.ink])
    assert.ok(ratio(channels(text), over) >= 4.5, text);
});
test("lines and bars stand out, and brightness alone tells the steps apart", () => {
  const steps = ride.score.map((c) => light(channels(c)));
  atLeast(3, [
    ...ride.score.map((c): [string, string] => [c, ride.dusk]),
    [ride.noScore, ride.dusk],
    [ride.way, ride.duskRaised],
    [ride.marker, ride.dusk],
    ...[ride.turns, ride.glide, ride.air, ride.standing].map(
      (c): [string, string] => [c, ride.sky],
    ),
  ]);
  for (let i = 1; i < steps.length; i++)
    assert.ok((steps[i]! + 0.05) / (steps[i - 1]! + 0.05) > 1.2, `${i}`);
  // Left and right turns, for colour-blind riders
  for (const [look, s] of Object.entries(STYLES))
    assert.ok(contrast(s.left, s.right) >= 1.8, look);
});
test("the riding pages take every colour from the design system", () => {
  for (const file of [
    "coach/day/DayOverview.tsx",
    "coach/day/RideMap.tsx",
    "coach/day/ScoreCurve.tsx",
    "coach/day/model.ts",
    "coach/replay/FlatReplay.tsx",
    "coach/replay/Hud.tsx",
    "coach/replay/PlayBar.tsx",
    "coach/replay/Replay.tsx",
    "coach/replay/ReplayScreen.tsx",
    "coach/replay/Scrubber.tsx",
    "recording/RecordedReplay.tsx",
    "recording/TrackView.tsx",
  ])
    assert.doesNotMatch(
      readFileSync(`apps/mobile/src/features/${file}`, "utf8"),
      /["'`]#[0-9A-Fa-f]{3,8}\b/,
      file,
    );
});
