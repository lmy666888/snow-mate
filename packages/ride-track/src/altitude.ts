import { altitudeOf } from "./geo";
import { average, quantile } from "./smooth";
import type { GpsFix, PressureSample } from "./types";
export interface Altitude {
  /** Seconds, rising. */
  t: number[];
  z: number[];
  /** 0 to 1 for each value: how far it can be trusted. */
  trust: number[];
  source: "pressure" | "gps" | "none";
}
/** Trust in a height from pressure with a level from GPS, from pressure whose
 * level is unknown there, and from GPS alone. */
export const TRUST = { fused: 0.9, unlevelled: 0.6, gps: 0.4 } as const;
const BIN_S = 60,
  /** GPS heights wander for minutes, the weather changes over hours. */
  SLOW_S = 600,
  /** Within this time of a pressure sample a fix can set its level. */
  NEAR_S = 10;
/**
 * One height curve from two sensors. Air pressure shows every small change but
 * drifts with the weather; GPS knows the level but wanders. So the shape comes
 * from pressure and is pulled slowly to the GPS level. Without pressure the
 * smoothed GPS height is all there is, and it is trusted less.
 */
export function fuseAltitude(
  gps: readonly GpsFix[],
  pressure: readonly PressureSample[],
): Altitude {
  const fixes = gps.filter((f) => f.altitudeM !== null);
  if (pressure.length < 2)
    return {
      t: fixes.map((f) => f.timestampUs / 1e6),
      z: average(
        fixes.map((f) => f.altitudeM!),
        30,
      ),
      trust: fixes.map(() => TRUST.gps),
      source: fixes.length ? "gps" : "none",
    };
  const t = pressure.map((p) => p.timestampUs / 1e6),
    air = average(
      pressure.map((p) => altitudeOf(p.hPa)),
      3,
    );
  // How far GPS lies above the pressure height, minute by minute
  const minutes = new Map<number, { miss: number[]; weight: number }>();
  let k = 0;
  for (const f of fixes) {
    const s = f.timestampUs / 1e6;
    while (k + 1 < t.length && Math.abs(t[k + 1]! - s) <= Math.abs(t[k]! - s))
      k++;
    if (Math.abs(t[k]! - s) > NEAR_S) continue;
    const key = Math.floor(s / BIN_S),
      bin = minutes.get(key) ?? { miss: [], weight: 0 };
    bin.miss.push(f.altitudeM! - air[k]!);
    bin.weight += 1 / Math.max(3, f.accuracyM) ** 2;
    minutes.set(key, bin);
  }
  const bins = [...minutes].map(([key, b]) => ({
    s: (key + 0.5) * BIN_S,
    miss: quantile(b.miss, 0.5),
    weight: b.weight,
  }));
  if (!bins.length)
    return {
      t,
      z: air,
      trust: t.map(() => TRUST.unlevelled),
      source: "pressure",
    };
  const level = (s: number) => {
    let sum = 0,
      all = 0,
      near = Infinity;
    for (const b of bins) {
      const d = Math.abs(b.s - s),
        // The last part keeps the nearest level when nothing is close.
        w = b.weight * (Math.exp(-0.5 * (d / SLOW_S) ** 2) + 1e-9 / (1 + d));
      sum += w * b.miss;
      all += w;
      near = Math.min(near, d);
    }
    return { miss: sum / all, near };
  };
  // Changes slowly, so it is worked out once a minute.
  const first = t[0]!,
    levels = Array.from(
      { length: Math.ceil((t.at(-1)! - first) / BIN_S) + 2 },
      (_, i) => level(first + i * BIN_S),
    );
  return {
    t,
    z: air.map((z, i) => {
      const at = (t[i]! - first) / BIN_S,
        n = Math.floor(at),
        a = levels[n]!.miss;
      return z + a + (levels[n + 1]!.miss - a) * (at - n);
    }),
    trust: t.map((s) =>
      levels[Math.round((s - first) / BIN_S)]!.near < 2 * SLOW_S
        ? TRUST.fused
        : TRUST.unlevelled,
    ),
    source: "pressure",
  };
}
