import {
  accelerationAt,
  angularVelocityAt,
  temperatureAt,
  type LogEvent,
  type LogTotals,
  type ParsedLog,
  type Triple,
} from "./parse";

export interface AxisStats {
  mean: Triple;
  std: Triple;
}
export interface QualityReport {
  deviceId: string;
  sessionId: string;
  origin: string;
  firmwareVersion: string;
  placement: string;
  durationSeconds: number;
  nominalHz: number;
  /** Against the MCU crystal. Null for recordings shorter than 10 s. */
  measuredHz: number | null;
  /** IMU clock rate relative to the MCU crystal. */
  imuClockPpm: number | null;
  /** RMS deviation of sample times from an even rate, on the IMU clock. */
  jitterRmsUs: number | null;
  received: number;
  missing: number;
  missingFraction: number;
  largestGapSamples: number;
  endedNormally: boolean;
  damage: ParsedLog["damage"];
  totals: LogTotals | null;
  events: LogEvent[];
  temperatureC: { min: number; max: number } | null;
  /** Recomputed from the logged samples of the initial still window. */
  still: {
    seconds: number;
    gyroDps: AxisStats;
    accelerationMps2: AxisStats;
    gravityMps2: number;
  } | null;
  /** Angle about each sensor axis after removing the initial gyro bias. Only
   * meaningful for a turn about one axis. Null if samples are missing. */
  rotationDeg: Triple | null;
}
const DEG = 180 / Math.PI;

function stats(
  from: number,
  to: number,
  value: (i: number) => Triple,
): AxisStats {
  const n = to - from,
    mean: Triple = [0, 0, 0],
    std: Triple = [0, 0, 0];
  for (let i = from; i < to; i++)
    value(i).forEach((v, axis) => (mean[axis] += v / n));
  for (let i = from; i < to; i++)
    value(i).forEach((v, axis) => (std[axis] += (v - mean[axis]) ** 2 / n));
  return { mean, std: std.map(Math.sqrt) as Triple };
}
/** Least squares; centred to keep precision with large microsecond values. */
function fit(n: number, x: (i: number) => number, y: (i: number) => number) {
  let mx = 0,
    my = 0,
    sxx = 0,
    sxy = 0,
    syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x(i) - mx,
      dy = y(i) - my;
    mx += dx / (i + 1);
    my += dy / (i + 1);
    sxx += dx * (x(i) - mx);
    sxy += dx * (y(i) - my);
    syy += dy * (y(i) - my);
  }
  const slope = sxy / sxx;
  return { slope, rms: Math.sqrt(Math.max(0, syy - slope * sxy) / n) };
}

export function qualityReport(log: ParsedLog): QualityReport {
  const { header, count, sequence, timestampUs, anchors, totals } = log,
    period = 1e6 / header.nominalHz;
  // The end record knows about samples lost after the last one stored.
  const expected = Math.max(
      count ? sequence[count - 1] + 1 : 0,
      totals ? totals.samples + totals.missing : 0,
    ),
    missing = expected - count;
  let largestGap = count ? sequence[0] : 0;
  for (let i = 1; i < count; i++)
    largestGap = Math.max(largestGap, sequence[i] - sequence[i - 1] - 1);
  const even =
    count >= 10
      ? fit(
          count,
          (i) => sequence[i],
          (i) => timestampUs[i] - timestampUs[0] - sequence[i] * period,
        )
      : null;
  const span = anchors.length
      ? anchors[anchors.length - 1].mcuUs - anchors[0].mcuUs
      : 0,
    mcu =
      span >= 10e6
        ? fit(
            anchors.length,
            (i) => anchors[i].sequence,
            (i) => anchors[i].mcuUs - anchors[0].mcuUs,
          )
        : null;
  // The firmware logs its still window first; use only its unbroken samples.
  let stillEnd = 0;
  while (
    stillEnd < Math.min(count, header.calibration.samples) &&
    sequence[stillEnd] === stillEnd
  )
    stillEnd++;
  const gyro = (i: number) =>
      angularVelocityAt(log, i).map((v) => v * DEG) as Triple,
    stillOk = header.calibration.still && stillEnd >= header.nominalHz,
    gyroDps = stillOk ? stats(0, stillEnd, gyro) : null,
    accelerationMps2 = stillOk
      ? stats(0, stillEnd, (i) => accelerationAt(log, i))
      : null;
  let rotation: Triple | null = null;
  if (gyroDps && missing === 0) {
    rotation = [0, 0, 0];
    let previous = gyro(0);
    for (let i = 1; i < count; i++) {
      const rate = gyro(i),
        dt = (timestampUs[i] - timestampUs[i - 1]) / 1e6;
      for (let a = 0; a < 3; a++)
        rotation[a] += ((rate[a] + previous[a]) / 2 - gyroDps.mean[a]) * dt;
      previous = rate;
    }
  }
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < count; i++) {
    min = Math.min(min, temperatureAt(log, i));
    max = Math.max(max, temperatureAt(log, i));
  }
  return {
    deviceId: header.deviceId,
    sessionId: header.sessionId,
    origin: header.origin,
    firmwareVersion: header.firmwareVersion,
    placement: header.placement,
    durationSeconds: count
      ? (timestampUs[count - 1] - timestampUs[0]) / 1e6
      : 0,
    nominalHz: header.nominalHz,
    measuredHz: mcu ? 1e6 / mcu.slope : null,
    imuClockPpm:
      mcu && even ? ((period + even.slope) / mcu.slope - 1) * 1e6 : null,
    jitterRmsUs: even ? even.rms : null,
    received: count,
    missing,
    missingFraction: expected ? missing / expected : 0,
    largestGapSamples: largestGap,
    endedNormally: totals !== null && totals.reason === "button",
    damage: log.damage,
    totals,
    events: log.events,
    temperatureC: count ? { min, max } : null,
    still:
      gyroDps && accelerationMps2
        ? {
            seconds: stillEnd / header.nominalHz,
            gyroDps,
            accelerationMps2,
            gravityMps2: Math.hypot(...accelerationMps2.mean),
          }
        : null,
    rotationDeg: rotation,
  };
}

export interface StillReport {
  minutes: { minute: number; gyroDps: Triple; temperatureC: number }[];
  /** Largest change of a one-minute gyro mean from the first minute. */
  maxBiasChangeDps: Triple | null;
  gravityMps2: number;
  accelerationMps2: AxisStats;
  gyroDps: AxisStats;
}
/** For recordings in which the device was not moved at all. */
export function stillReport(log: ParsedLog): StillReport {
  if (!log.count) throw new Error("The recording has no samples");
  const gyro = (i: number) =>
      angularVelocityAt(log, i).map((v) => v * DEG) as Triple,
    minutes: StillReport["minutes"] = [],
    start = log.timestampUs[0];
  for (let from = 0, minute = 0; from < log.count; minute++) {
    let to = from,
      heat = 0;
    while (to < log.count && log.timestampUs[to] < start + (minute + 1) * 60e6)
      heat += temperatureAt(log, to++);
    // Skip empty minutes and a final fragment too short to average.
    if (to - from >= log.header.nominalHz * 30)
      minutes.push({
        minute,
        gyroDps: stats(from, to, gyro).mean,
        temperatureC: heat / (to - from),
      });
    from = to;
  }
  const all = stats(0, log.count, (i) => accelerationAt(log, i));
  return {
    minutes,
    maxBiasChangeDps:
      minutes.length > 1
        ? ([0, 1, 2].map((a) =>
            Math.max(
              ...minutes.map((m) =>
                Math.abs(m.gyroDps[a] - minutes[0].gyroDps[a]),
              ),
            ),
          ) as Triple)
        : null,
    gravityMps2: Math.hypot(...all.mean),
    accelerationMps2: all,
    gyroDps: stats(0, log.count, gyro),
  };
}
