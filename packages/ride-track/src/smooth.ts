/** Position and velocity along one axis. */
type State = [p: number, v: number, pp: number, pv: number, vv: number];
/**
 * Kalman filter run forwards and backwards (Rauch-Tung-Striebel) with a
 * constant-velocity model. `jolt` is how hard the rider may accelerate, in m/s².
 */
export function smoothAxis(
  times: readonly number[],
  values: readonly number[],
  errors: readonly number[],
  jolt: number,
): { p: number[]; v: number[] } {
  const filtered: State[] = [],
    predicted: State[] = [];
  times.forEach((t, i) => {
    let s: State;
    if (!i) s = [values[0]!, 0, errors[0]! ** 2, 0, 400];
    else {
      const dt = t - times[i - 1]!,
        [p, v, pp, pv, vv] = filtered[i - 1]!,
        q = jolt * jolt;
      s = [
        p + v * dt,
        v,
        pp + 2 * dt * pv + dt * dt * vv + (q * dt ** 3) / 3,
        pv + dt * vv + (q * dt * dt) / 2,
        vv + q * dt,
      ];
    }
    predicted.push(s);
    const [p, v, pp, pv, vv] = s,
      total = pp + errors[i]! ** 2,
      kp = pp / total,
      kv = pv / total,
      miss = values[i]! - p;
    filtered.push([
      p + kp * miss,
      v + kv * miss,
      (1 - kp) * pp,
      (1 - kp) * pv,
      vv - kv * pv,
    ]);
  });
  const p = filtered.map((s) => s[0]),
    v = filtered.map((s) => s[1]);
  for (let i = times.length - 2; i >= 0; i--) {
    const dt = times[i + 1]! - times[i]!,
      [fp, fv, pp, pv, vv] = filtered[i]!,
      [np, nv, a, b, d] = predicted[i + 1]!,
      det = a * d - b * b,
      // Covariance of this state with the next one, times the inverse of the next.
      c0 = pp + dt * pv,
      c1 = pv + dt * vv,
      dp = p[i + 1]! - np,
      dv = v[i + 1]! - nv;
    p[i] = fp + ((c0 * d - pv * b) * dp + (pv * a - c0 * b) * dv) / det;
    v[i] = fv + ((c1 * d - vv * b) * dp + (vv * a - c1 * b) * dv) / det;
  }
  return { p, v };
}
/** Mean over a window centred on each value. */
export function average(values: readonly number[], half: number): number[] {
  const sums = [0];
  for (const v of values) sums.push(sums.at(-1)! + v);
  return values.map((_, i) => {
    const a = Math.max(0, i - half),
      b = Math.min(values.length, i + half + 1);
    return (sums[b]! - sums[a]!) / (b - a);
  });
}
export function quantile(values: readonly number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}
