// Owner-requested blush direction. Keep semantic colors centralized across every screen.
export const colors = {
  background: "#FFF1F4",
  surface: "#FFFAFC",
  raised: "#F5E4EC",
  border: "#E8CEDA",
  text: "#493541",
  muted: "#806572",
  accent: "#885A7C",
  ink: "#FFFFFF",
  green: "#536E60",
  coral: "#B96780",
  gold: "#8A6840",
  overlay: "#FFF6F2ED",
};
/** Riding: the day, one run and the replay. A dusk sky for maps and pictures,
 * tinted cards around them. Pairs are checked in tests/ride-colors.test.ts. */
export const ride = {
  page: "#FEEBF2",
  /** Cards. `text` and `muted` can be read on each of them. */
  rose: "#FFE9F0",
  lilac: "#EBDFFA",
  peach: "#FFE3D1",
  sky: "#D9EBFB",
  muted: "#6A4A5C",
  line: "#D9B9CE",
  warn: "#7A4A12",
  /** Dark panels: maps, curves, the picture before it is ready. */
  dusk: "#2E1C5A",
  duskRaised: "#442E7C",
  duskLine: "#6A54A6",
  light: "#FFF3F7",
  lightMuted: "#DCCBF2",
  /** The demo score from low to high: darker to brighter on dusk. */
  score: ["#8F70D9", "#E27CCF", "#FF9A8F", "#FFD57A"],
  noScore: "#A79CC4",
  fall: "#A03A12",
  best: "#8A2A72",
  /** Moves. Each also has its name beside it. */
  turns: "#B02A78",
  glide: "#2C78B4",
  air: "#C2620E",
  standing: "#7D718F",
  /** The way and the marker of a real track on dusk. */
  way: "#FF8FBC",
  marker: "#FFC24A",
  /** Words over the picture of a replay. */
  glass: "#2B1B54D9",
  glassLine: "#FFFFFF40",
  glassScale: "#FFFFFF66",
  glow: "#FFD9EA",
} as const;
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  huge: 48,
};
export const radii = { sm: 12, md: 20, lg: 28, pill: 999 };
export const type = {
  caption: 11,
  label: 13,
  body: 15,
  title: 24,
  display: 36,
  hero: 44,
};
