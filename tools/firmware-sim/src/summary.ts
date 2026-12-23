import { stateNames } from "./analyse";
import type { Run } from "./renode";
import { complete, type Scenario } from "./scenarios";

const round = (v: number, digits = 3) => Number(v.toFixed(digits));

export function summarise(name: string, scenario: Scenario, run: Run) {
  const { log, comparison: c, trace, cuts } = run,
    max = (key: "fifo" | "queue") =>
      trace.points.reduce((m, p) => Math.max(m, p[key]), 0);
  return {
    name,
    title: scenario.title,
    origin: log?.header.origin ?? null,
    firmwareVersion: log?.header.firmwareVersion ?? null,
    virtualSeconds: run.virtualS,
    endState: stateNames[trace.points.at(-1)?.state ?? 0],
    stopReason: log?.totals?.reason ?? null,
    samples: c?.samples ?? 0,
    /** Samples the simulated IMU could not store because its FIFO was full. */
    droppedByImu: trace.stats.dropped ?? 0,
    missingInLog: c?.missing ?? 0,
    reportedMissing: log?.totals?.missing ?? null,
    wrongValues: c?.wrongValues ?? 0,
    wrongTimes: c?.wrongTimes ?? 0,
    maxFifoFrames: trace.stats.max_fifo ?? max("fifo"),
    fifoCapacity: trace.stats.capacity ?? null,
    maxQueueBlocks: max("queue"),
    reportedMaxQueueBlocks: log?.totals?.maxQueuedBlocks ?? null,
    longestWriteMs: log?.totals
      ? round(log.totals.maxSdWriteUs / 1000, 1)
      : null,
    sdErrors: log?.totals?.sdErrors ?? null,
    imuErrors: log?.totals?.imuErrors ?? null,
    interruptsMissed: log?.totals?.interruptsMissed ?? null,
    damagedBlocks: log?.damage.corruptBlocks.length ?? 0,
    busConflicts: trace.stats.bus_conflicts ?? 0,
    powerCuts: cuts.length
      ? {
          count: cuts.length,
          readable: cuts.filter((x) => x.readable).length,
          wrongValues: cuts.reduce((n, x) => n + x.wrongValues, 0),
          tornSectors: cuts.filter((x) => x.tornSector).length,
          longestLostSeconds: round(Math.max(...cuts.map((x) => x.lostS))),
          meanLostSeconds: round(
            cuts.reduce((n, x) => n + x.lostS, 0) / cuts.length,
          ),
        }
      : null,
    midWriteCuts: run.midWriteCuts.length
      ? {
          count: run.midWriteCuts.length,
          readable: run.midWriteCuts.filter((x) => x.readable).length,
          wrongValues: run.midWriteCuts.reduce((n, x) => n + x.wrongValues, 0),
          longestLostSeconds: round(
            Math.max(...run.midWriteCuts.map((x) => x.lostS)),
          ),
        }
      : null,
    restart: run.restart,
    knownIssue: scenario.knownIssue ?? null,
    marks: trace.marks,
    timeline: timeline(run),
  };
}
export type Summary = ReturnType<typeof summarise>;

/** At most 240 steps, each with the highest value inside it, so that short
 * peaks stay visible. `drops` and `writes` are counts per step. */
function timeline({ trace: { points } }: Run) {
  const end = points.at(-1)?.t ?? 0,
    stepS = Math.max(0.25, Math.ceil((end / 240) * 4) / 4),
    n = Math.ceil(end / stepS),
    zeros = () => new Array<number>(n).fill(0),
    result = {
      stepS,
      fifo: zeros(),
      queue: zeros(),
      writes: zeros(),
      busyPercent: zeros(),
      drops: zeros(),
      state: zeros(),
    },
    seen = zeros();
  let previous = points[0];
  for (const p of points) {
    const i = Math.min(n - 1, Math.floor(p.t / stepS));
    result.fifo[i] = Math.max(result.fifo[i], p.fifo);
    result.queue[i] = Math.max(result.queue[i], p.queue);
    result.writes[i] += p.writes - previous.writes;
    result.drops[i] += p.dropped - previous.dropped;
    result.busyPercent[i] += p.busy;
    result.state[i] = p.state;
    seen[i]++;
    previous = p;
  }
  result.busyPercent = result.busyPercent.map((b, i) =>
    seen[i] ? Math.round((100 * b) / seen[i]) : 0,
  );
  return result;
}

/** Differences from what the scenario has to show. */
export function problems(s: Summary, scenario: Scenario): string[] {
  const e = { ...complete, ...scenario.expect },
    found: string[] = [],
    same = (what: string, actual: unknown, wanted: unknown) => {
      if (actual !== wanted) found.push(`${what} is ${actual}, not ${wanted}`);
    };
  same("origin", s.origin, "synthetic");
  same("firmware", s.firmwareVersion, "0.1.0-sim");
  same("end state", s.endState, e.endState);
  same("stop reason", s.stopReason, e.stopReason);
  if (e.reportedMissing !== null) {
    same("reported missing", s.reportedMissing, e.reportedMissing);
    same("missing in log", s.missingInLog, e.missingInLog);
  }
  same("wrong samples", s.wrongValues + s.wrongTimes > 0, e.wrongSamples);
  same("drops at the IMU", s.droppedByImu > 0, e.dropsAtImu);
  same("damaged blocks", s.damagedBlocks, 0);
  same("bus conflicts", s.busConflicts, 0);
  if (!s.samples) found.push("no samples");
  // Unless a known issue says otherwise, the log must own up to every loss.
  if (e.reportedMissing === null && !scenario.knownIssue) {
    same("reported missing", s.reportedMissing, s.droppedByImu);
    same("missing in log", s.missingInLog, s.droppedByImu);
  }
  for (const cuts of [s.powerCuts, s.midWriteCuts])
    if (cuts) {
      same("readable after a cut", cuts.readable, cuts.count);
      same("wrong values after a cut", cuts.wrongValues, 0);
      if (cuts.longestLostSeconds > 1)
        found.push(`a cut lost ${cuts.longestLostSeconds} s`);
    }
  if (s.restart) {
    same("files", s.restart.files.join(), "LOG00001.SMB,LOG00002.SMB");
    same("old log kept", s.restart.oldLogUnchanged, true);
    same("wrong values after restart", s.restart.wrongValues, 0);
  }
  return found;
}
