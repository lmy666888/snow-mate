/** Finds three deliberate knocks in an acceleration stream. Results are
 * candidates for a person to confirm, never an automatic alignment. */
export interface AccelerationStream {
  count: number;
  sequence: ArrayLike<number>;
  timestampUs: ArrayLike<number>;
  /** m/s², any axes. */
  acceleration(i: number): readonly [number, number, number];
}
export interface KnockCandidate {
  timesUs: [number, number, number];
  /** Weakest knock compared with the movement around it. */
  score: number;
}
// Thresholds are design values, not yet checked against a real board.
const MIN_STEP = 10, // m/s² between neighbouring samples
  RINGING_US = 100_000,
  ONSET_US = 20_000,
  ONSET_RATIO = 0.3,
  MIN_GAP_US = 150_000,
  MAX_GAP_US = 1_200_000,
  MAX_GAP_RATIO = 2,
  MIN_STRENGTH_RATIO = 0.25,
  QUIET_US = 1_000_000,
  MAX_QUIET_RATIO = 0.2;

export function findTripleKnocks(stream: AccelerationStream): KnockCandidate[] {
  const { count, sequence, timestampUs: t } = stream,
    step = new Float64Array(count);
  let previous = count ? stream.acceleration(0) : null;
  for (let i = 1; i < count; i++) {
    const a = stream.acceleration(i);
    // A step across lost samples is not a knock.
    if (sequence[i] === sequence[i - 1] + 1)
      step[i] = Math.hypot(
        a[0] - previous![0],
        a[1] - previous![1],
        a[2] - previous![2],
      );
    previous = a;
  }
  // One impact rings for a while: keep its strongest step, timed at its onset.
  const hits: { first: number; last: number; strength: number }[] = [];
  for (let i = 1; i < count; i++) {
    if (step[i] < MIN_STEP) continue;
    const hit = hits.at(-1);
    if (hit && t[i] - t[hit.first] <= RINGING_US) {
      hit.last = i;
      hit.strength = Math.max(hit.strength, step[i]);
    } else hits.push({ first: i, last: i, strength: step[i] });
  }
  // The onset may lie below MIN_STEP, so look back from the first strong step.
  for (const hit of hits) {
    const loud = (i: number) => step[i] >= hit.strength * ONSET_RATIO;
    while (!loud(hit.first)) hit.first++;
    for (let i = hit.first - 1; i > 0 && t[hit.last] - t[i] <= RINGING_US; i--)
      if (t[hit.first] - t[i] > ONSET_US) break;
      else if (loud(i)) hit.first = i;
  }

  const found: KnockCandidate[] = [];
  for (let k = 0; k + 2 < hits.length; k++) {
    const three = [hits[k], hits[k + 1], hits[k + 2]],
      [a, b, c] = three.map((h) => t[h.first]),
      gaps = [b - a, c - b],
      strengths = three.map((h) => h.strength),
      weakest = Math.min(...strengths);
    if (
      Math.min(...gaps) < MIN_GAP_US ||
      Math.max(...gaps) > MAX_GAP_US ||
      Math.max(...gaps) > MAX_GAP_RATIO * Math.min(...gaps) ||
      weakest < MIN_STRENGTH_RATIO * Math.max(...strengths)
    )
      continue;
    // Riding also produces impacts, but not three alone in a quiet moment.
    let from = three[0].first,
      to = three[2].last;
    while (from > 0 && a - t[from - 1] <= QUIET_US) from--;
    while (to < count - 1 && t[to + 1] - c <= QUIET_US) to++;
    if (sequence[to] - sequence[from] !== to - from) continue;
    let sum = 0,
      n = 0,
      loudest = 0;
    for (let i = from; i <= to; i++) {
      if (
        three.some(
          (h) =>
            t[i] >= t[h.first] - ONSET_US && t[i] - t[h.first] <= RINGING_US,
        )
      )
        continue;
      sum += step[i] ** 2;
      n++;
      loudest = Math.max(loudest, step[i]);
    }
    const noise = n ? Math.sqrt(sum / n) : 0;
    if (loudest > weakest * 0.5 || noise > weakest * MAX_QUIET_RATIO) continue;
    found.push({ timesUs: [a, b, c], score: weakest / (noise + 0.5) });
  }
  return found;
}
