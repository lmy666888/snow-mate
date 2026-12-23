import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./firmware";
import { scenarios } from "./scenarios";
import { simulate } from "./renode";
import { problems, summarise } from "./summary";

const names = process.argv.slice(2).filter((a) => !a.startsWith("--")),
  all = Object.keys(scenarios),
  chosen = process.argv.includes("--ci")
    ? all.filter((n) => scenarios[n].ci)
    : names.length
      ? names
      : all,
  parallel = 4;
for (const name of chosen)
  if (!scenarios[name])
    throw new Error(`Unknown scenario ${name}: ${all.join(", ")}`);
const out = join(ROOT, ".local/sim");
mkdirSync(out, { recursive: true });
const queue = [...chosen];
let failed = false;
await Promise.all(
  Array.from({ length: parallel }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const dir = join(out, name);
      rmSync(dir, { recursive: true, force: true });
      try {
        const run = await simulate(scenarios[name], dir),
          s = summarise(name, scenarios[name], run);
        writeFileSync(join(dir, "summary.json"), JSON.stringify(s));
        const wrong = problems(s, scenarios[name]);
        if (wrong.length) failed = true;
        console.log(
          JSON.stringify({ ...s, marks: undefined, timeline: undefined }),
        );
        console.log(
          `${name}: ${wrong.length ? `FAILED: ${wrong.join("; ")}` : "as expected"}, ${run.wallS.toFixed(0)} s`,
        );
      } catch (error) {
        failed = true;
        console.error(
          `${name}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }),
);
if (failed) process.exitCode = 1;
