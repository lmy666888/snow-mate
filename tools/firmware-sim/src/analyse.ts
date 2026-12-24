import { parseLog, type ParsedLog } from "@snowmate/motion-log";
import { FIELDS, HZ } from "./input";

export interface Comparison {
  samples: number;
  /** Position in the input of the log's first sample. */
  firstInput: number;
  /** Logged values that differ from the input at their sequence number. */
  wrongValues: number;
  /** Logged times that differ from the IMU's counter at their sequence. */
  wrongTimes: number;
  /** Sequence numbers without a sample, up to the last logged one. */
  missing: number;
}

/** Compares every logged sample with the input it came from. A sample at the
 * wrong sequence number counts as wrong, so an uncounted loss shows up. */
export function compare(log: ParsedLog, input: Int16Array): Comparison {
  const equal = (i: number, at: number) => {
      for (let k = 0; k < 6; k++)
        if (log.raw[i * 6 + k] !== input[at * FIELDS + k]) return false;
      return log.temperature[i] === input[at * FIELDS + 6];
    },
    probe = Math.min(20, log.count),
    limit = Math.min(input.length / FIELDS - probe, 60 * HZ);
  let firstInput = 0;
  const matches = (at: number) => {
    for (let i = 0; i < probe; i++) if (!equal(i, at + i)) return false;
    return true;
  };
  while (firstInput < limit && !matches(firstInput)) firstInput++;
  if (firstInput >= limit) throw new Error("The log does not match the input");
  let wrongValues = 0,
    wrongTimes = 0;
  for (let i = 0; i < log.count; i++) {
    if (!equal(i, firstInput + log.sequence[i])) wrongValues++;
    if (log.timestampUs[i] !== log.sequence[i] * (1e6 / HZ)) wrongTimes++;
  }
  return {
    samples: log.count,
    firstInput,
    wrongValues,
    wrongTimes,
    missing: log.count ? log.sequence[log.count - 1] + 1 - log.count : 0,
  };
}

export interface TracePoint {
  t: number;
  state: number;
  fifo: number;
  queue: number;
  busy: number;
  writes: number;
  dropped: number;
}
export interface Trace {
  points: TracePoint[];
  marks: { t: number; action: string; value: number }[];
  stats: Record<string, number>;
}
export const stateNames = [
  "idle",
  "calibrating",
  "recording",
  "closing",
  "imu_fault",
  "sd_fault",
];

export function parseTrace(text: string): Trace {
  const trace: Trace = { points: [], marks: [], stats: {} };
  for (const line of text.split("\n")) {
    const p = line.split(" ");
    if (p[0] === "#")
      trace.marks.push({ t: Number(p[1]), action: p[2], value: Number(p[3]) });
    else if (p[0] === "=") trace.stats[p[1]] = Number(p[2]);
    else if (p.length === 7) {
      const [t, state, fifo, queue, busy, writes, dropped] = p.map(Number);
      trace.points.push({ t, state, fifo, queue, busy, writes, dropped });
    }
  }
  return trace;
}

/** What a computer can still read from the card. */
export function readable(bytes: Uint8Array | null): ParsedLog | null {
  if (!bytes || bytes.length < 512) return null;
  try {
    return parseLog(bytes);
  } catch {
    return null;
  }
}
