// Collects the results of every scenario for the Hardware Lab's Simulation
// page. Run `pnpm sim` first, without arguments.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./firmware";
import { scenarios } from "./scenarios";
import { problems, type Summary } from "./summary";

const runs = Object.entries(scenarios).map(([name, scenario]) => {
  const path = join(ROOT, `.local/sim/${name}/summary.json`);
  if (!existsSync(path)) throw new Error(`${name} has not been run`);
  const summary = JSON.parse(readFileSync(path, "utf8")) as Summary,
    wrong = problems(summary, scenario);
  if (wrong.length) throw new Error(`${name}: ${wrong.join("; ")}`);
  return {
    ...summary,
    title: scenario.title,
    knownIssue: scenario.knownIssue ?? null,
  };
});
const target = "apps/hardware-lab/src/simulation-results.json";
writeFileSync(
  join(ROOT, target),
  `${JSON.stringify({ label: "SIMULATED FIRMWARE RUN", renode: "1.17.1", runs })}\n`,
);
console.log(`${runs.length} runs written to ${target}`);
