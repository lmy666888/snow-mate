import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ROOT } from "../src/firmware";
import { scenarios } from "../src/scenarios";
import { problems, type Summary } from "../src/summary";

const published = JSON.parse(
  readFileSync(
    join(ROOT, "apps/hardware-lab/src/simulation-results.json"),
    "utf8",
  ),
) as { label: string; runs: Summary[] };

test("the published results are labelled and cover every scenario", () => {
  assert.equal(published.label, "SIMULATED FIRMWARE RUN");
  assert.deepEqual(
    published.runs.map((r) => r.name),
    Object.keys(scenarios),
  );
  for (const run of published.runs) {
    assert.equal(run.origin, "synthetic");
    assert.deepEqual(problems(run, scenarios[run.name]), []);
  }
});

test("an unreported loss or a real-labelled log fails", () => {
  const run = published.runs[0],
    check = (change: Partial<Summary>) =>
      problems({ ...run, ...change } as Summary, scenarios[run.name]);
  assert.equal(check({ missingInLog: 1 }).length, 1);
  assert.equal(check({ wrongTimes: 1 }).length, 1);
  assert.match(
    check({ origin: "real_unverified" } as Partial<Summary>).join(),
    /origin/,
  );
  assert.match(check({ firmwareVersion: "0.1.0" }).join(), /firmware/);
});
