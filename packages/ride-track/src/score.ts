import type { RunScorer } from "./types";
/** Placeholder rules, not a judgement of technique. Always shown as DEMO SCORE. */
export const demoScorer: RunScorer = {
  id: "demo-rules-1",
  demo: true,
  score: ({ turns, rhythm, balance, flow }) =>
    turns < 6
      ? null
      : Math.round(100 * (0.4 * rhythm + 0.3 * balance + 0.3 * flow)),
};
