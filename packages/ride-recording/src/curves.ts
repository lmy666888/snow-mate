import { altitudeOf, type RideInput } from "@snowmate/ride-track";
/** A fix worse than this shows neither a place nor a speed worth drawing. */
export const ACCURACY_M = 30;
const SPEED_ACCURACY_MPS = 5,
  /** How long a pause is normal. After a longer one the line starts anew. */
  LIMIT_US = { speed: 5e6, altitude: 5e6, push: 0.5e6, turn: 0.5e6 };
type Column = (number | null)[];
type Key = keyof typeof LIMIT_US;
/** What the charts show, one row for each second that has any data. */
export interface Curves {
  /** Seconds since the start, ascending. Seconds without data are left out. */
  s: number[];
  /** km/h. Null without a valid and precise GPS fix. */
  speed: Column;
  /** Metres. Null without air pressure and GPS height. */
  altitude: Column;
  /** Length of the acceleration in g: the highest sample and the average. */
  pushMax: Column;
  pushMean: Column;
  /** Length of the turning rate in degrees a second. */
  turnMax: Column;
  turnMean: Column;
  /** Seconds in which a line begins, because the time before has no data. */
  starts: Record<Key, number[]>;
  /** False when GPS never told the height, so pressure has no level. */
  level: boolean;
}
interface Total {
  max: number;
  sum: number;
  n: number;
}
/** Notes the seconds after a pause. */
function pieces(limitUs: number) {
  const starts: number[] = [];
  let last = -Infinity;
  return {
    starts,
    add(us: number) {
      const second = Math.floor(us / 1e6);
      if (us - last > limitUs && starts.at(-1) !== second) starts.push(second);
      last = us;
      return second;
    },
  };
}
/** Adds up samples while the file is read. Keeps three numbers a second, never
 * the samples, and the highest of them is exact. */
export function curveBuilder() {
  const speed = new Map<number, number>(),
    totals = { push: new Map<number, Total>(), turn: new Map<number, Total>() },
    parts = {
      speed: pieces(LIMIT_US.speed),
      push: pieces(LIMIT_US.push),
      turn: pieces(LIMIT_US.turn),
    };
  return {
    /** Values as iOS writes them: negative means unknown. */
    fix(us: number, accuracyM: number, mps: number, mpsAccuracy: number) {
      if (
        accuracyM > 0 &&
        accuracyM <= ACCURACY_M &&
        mps >= 0 &&
        mpsAccuracy >= 0 &&
        mpsAccuracy <= SPEED_ACCURACY_MPS
      )
        speed.set(parts.speed.add(us), mps * 3.6);
    },
    motion(key: "push" | "turn", us: number, x: number, y: number, z: number) {
      const size = Math.sqrt(x * x + y * y + z * z);
      if (!Number.isFinite(size)) return;
      const second = parts[key].add(us),
        total = totals[key].get(second);
      if (!total) totals[key].set(second, { max: size, sum: size, n: 1 });
      else {
        if (size > total.max) total.max = size;
        total.sum += size;
        total.n++;
      }
    },
    finish(input: Pick<RideInput, "gps" | "pressure">): Curves {
      const level = levelOf(input),
        height = new Map<number, number>(),
        heightParts = pieces(LIMIT_US.altitude);
      if (level !== null)
        for (const p of input.pressure)
          height.set(heightParts.add(p.timestampUs), altitudeOf(p.hPa) + level);
      const s = [
          ...new Set([
            ...speed.keys(),
            ...height.keys(),
            ...totals.push.keys(),
            ...totals.turn.keys(),
          ]),
        ].sort((a, b) => a - b),
        column = (
          digits: number,
          value: (second: number) => number | undefined,
        ): Column =>
          s.map((second) => {
            const v = value(second);
            return v === undefined ? null : Number(v.toFixed(digits));
          }),
        both = (key: "push" | "turn", digits: number, unit = 1) => ({
          max: column(digits, (at) => {
            const t = totals[key].get(at);
            return t && t.max * unit;
          }),
          mean: column(digits, (at) => {
            const t = totals[key].get(at);
            return t && (t.sum / t.n) * unit;
          }),
        }),
        push = both("push", 2),
        turn = both("turn", 0, 180 / Math.PI);
      return {
        s,
        speed: column(1, (at) => speed.get(at)),
        altitude: column(0, (at) => height.get(at)),
        pushMax: push.max,
        pushMean: push.mean,
        turnMax: turn.max,
        turnMean: turn.mean,
        starts: {
          speed: parts.speed.starts,
          altitude: heightParts.starts,
          push: parts.push.starts,
          turn: parts.turn.starts,
        },
        level: level !== null,
      };
    },
  };
}
/** Air pressure shows height differences well, GPS shows the level: metres to
 * add to the height by pressure. Null when no fix has a height. */
export function levelOf({
  gps,
  pressure,
}: Pick<RideInput, "gps" | "pressure">): number | null {
  let k = 0;
  const shifts: number[] = [];
  for (const f of gps) {
    while (
      k + 1 < pressure.length &&
      pressure[k + 1]!.timestampUs <= f.timestampUs
    )
      k++;
    const p = pressure[k];
    if (
      p &&
      f.altitudeM !== null &&
      f.accuracyM <= ACCURACY_M &&
      Math.abs(p.timestampUs - f.timestampUs) <= LIMIT_US.altitude
    )
      shifts.push(f.altitudeM - altitudeOf(p.hPa));
  }
  return shifts.sort((a, b) => a - b)[shifts.length >> 1] ?? null;
}

/** Seconds and value. */
export type Point = [s: number, value: number];
/** One step of the finger: a stretch of time. */
export interface Step {
  /** The values nearest to its middle. */
  speed: number | null;
  altitude: number | null;
  /** The highest of all samples in it, and their average. */
  pushMax: number | null;
  pushMean: number | null;
  turnMax: number | null;
  turnMean: number | null;
}
export interface CurveView {
  from: number;
  to: number;
  /** Seconds in one step. */
  width: number;
  steps: Step[];
  /** Lines, each broken where data is missing. No lowest or highest is lost. */
  speed: Point[][];
  altitude: Point[][];
  /** Pieces of neighbouring steps. */
  push: number[][];
  turn: number[][];
}
/** Never more steps than seconds, so that a step without data is a real gap. */
const STEPS = 160;
export function viewCurves(c: Curves, from: number, to: number): CurveView {
  const count = Math.max(1, Math.min(STEPS, Math.floor(to - from))),
    width = (to - from) / count,
    steps: Step[] = Array.from({ length: count }, () => ({
      speed: null,
      altitude: null,
      pushMax: null,
      pushMean: null,
      turnMax: null,
      turnMean: null,
    })),
    first = lowerBound(c.s, from),
    end = lowerBound(c.s, to),
    stepOf = (row: number) =>
      Math.min(count - 1, Math.floor((c.s[row]! - from) / width));
  /** Calls back for each value; `begins` after missing data. */
  function walk(
    values: Column,
    starts: readonly number[],
    use: (row: number, value: number, begins: boolean) => void,
  ) {
    let next = lowerBound(starts, from),
      begins = true;
    for (let row = first; row < end; row++) {
      for (; next < starts.length && starts[next]! <= c.s[row]!; next++)
        begins = true;
      const value = values[row];
      if (value === null || value === undefined) continue;
      use(row, value, begins);
      begins = false;
    }
  }
  function line(key: "speed" | "altitude") {
    const lines: Point[][] = [],
      nearest = new Float64Array(count).fill(Infinity);
    let low: Point | null = null,
      high: Point | null = null,
      last: Point | null = null,
      step = -1;
    const flush = () => {
      if (!low || !high || !last) return;
      for (const p of [low, high, last].sort((a, b) => a[0] - b[0]))
        if (lines.at(-1)!.at(-1)?.[0] !== p[0]) lines.at(-1)!.push(p);
      low = high = last = null;
    };
    walk(c[key], c.starts[key], (row, value, begins) => {
      const at = stepOf(row),
        point: Point = [c.s[row]!, value];
      if (begins || at !== step) flush();
      if (begins) lines.push([]);
      step = at;
      if (!low || value < low[1]) low = point;
      if (!high || value > high[1]) high = point;
      last = point;
      const away = Math.abs(point[0] + 0.5 - (from + (at + 0.5) * width));
      if (away < nearest[at]!) {
        nearest[at] = away;
        steps[at]![key] = value;
      }
    });
    flush();
    return lines;
  }
  function band(key: "push" | "turn") {
    const bands: number[][] = [],
      sums = new Float64Array(count),
      rows = new Uint32Array(count),
      maxKey = `${key}Max` as const,
      meanKey = `${key}Mean` as const;
    walk(c[maxKey], c.starts[key], (row, value, begins) => {
      const at = stepOf(row),
        step = steps[at]!;
      if (begins && bands.at(-1)?.at(-1) !== at) bands.push([]);
      const piece = bands.at(-1)!;
      if (piece.at(-1) !== at) piece.push(at);
      step[maxKey] = Math.max(step[maxKey] ?? 0, value);
      sums[at]! += c[meanKey][row] ?? 0;
      step[meanKey] = sums[at]! / ++rows[at]!;
    });
    return bands;
  }
  return {
    from,
    to,
    width,
    steps,
    speed: line("speed"),
    altitude: line("altitude"),
    push: band("push"),
    turn: band("turn"),
  };
}
function lowerBound(sorted: readonly number[], value: number) {
  let a = 0,
    b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m]! < value) a = m + 1;
    else b = m;
  }
  return a;
}
