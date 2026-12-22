import type { Vec3 } from "./engine";
import { GRAVITY_MPS2 as G } from "./turn-model";

export type AttitudeMode = "speed-aided" | "inertial-only";
export type AttitudeStatus = "calibrating" | "rejected" | "calibrated";
export const attitudeLimitations = [
  "Roll and pitch are relative to horizontal, not to the snow surface; slope angle is not removed.",
  "Assumes the sensor is rigidly fixed to the board and aligned with the board frame.",
  "Speed-aided correction assumes travel along the board's nose direction; skidding or sideslip adds error.",
  "Forward acceleration and braking are not compensated and mainly affect pitch.",
  "Inertial-only roll drifts with residual gyro bias between low-motion periods.",
  "Calibration cannot distinguish standing still from smooth constant-velocity gliding.",
  "Tested with simulated data only; no on-snow accuracy is established.",
];
/** Just under 2 s, so 2 s of samples at any supported rate completes a window. */
const CALIBRATION_S = 1.9;
const MIN_CALIBRATION_SAMPLES = 20;
/** Motion or noise limits while calibrating. */
const STILL_GYRO_MEAN = 0.05; // rad/s; a larger mean is treated as rotation, not bias
const STILL_GYRO_STD = 0.02; // rad/s, all axes combined
const STILL_ACCEL_STD = 0.21; // m/s², all axes combined
const STILL_GRAVITY_ERROR = 0.3; // m/s²
const STILL_SPEED = 2; // m/s; above plausible speed-sensor error at rest
/** Rotation is interpolated over shorter gaps; longer gaps lose the attitude. */
const MAX_GAP_S = 0.25;
const SPEED_HOLD_S = 1.5;
const SPEED_AIDED_TAU_S = 8;
const LOW_MOTION_TAU_S = 2;
const LOW_MOTION_GYRO = 0.05; // rad/s
const LOW_MOTION_ACCEL_ERROR = 0.3; // m/s²
const SPEED_AIDED_ACCEL_ERROR = 2; // m/s²

const norm = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const unit = (v: Vec3): Vec3 => {
  const n = norm(v);
  return [v[0] / n, v[1] / n, v[2] / n];
};
/** Exact solution of du/dt = -w × u for constant w over dt. */
function rotate(u: Vec3, w: Vec3, dt: number): Vec3 {
  const rate = norm(w),
    angle = -rate * dt;
  if (rate < 1e-12) return u;
  const k: Vec3 = [w[0] / rate, w[1] / rate, w[2] / rate],
    s = Math.sin(angle),
    c = Math.cos(angle),
    d = (k[0] * u[0] + k[1] * u[1] + k[2] * u[2]) * (1 - c);
  return unit([
    u[0] * c + (k[1] * u[2] - k[2] * u[1]) * s + k[0] * d,
    u[1] * c + (k[2] * u[0] - k[0] * u[2]) * s + k[1] * d,
    u[2] * c + (k[0] * u[1] - k[1] * u[0]) * s + k[2] * d,
  ]);
}
/** Tracks the body-frame up direction from a stationary start. */
export class AttitudeEstimator {
  status: AttitudeStatus = "calibrating";
  message = "Hold still for 2 s to calibrate.";
  gyroBias: Vec3 = [0, 0, 0];
  up: Vec3 | null = null;
  mode: AttitudeMode | null = null;
  private samples: { a: Vec3; w: Vec3; speed?: number }[] = [];
  private elapsed = 0;
  private lastRate: Vec3 = [0, 0, 0];
  private speed?: number;
  private speedAge = 0;

  private restart(status: AttitudeStatus, message: string) {
    this.status = status;
    this.message = message;
    this.up = null;
    this.mode = null;
    this.samples = [];
    this.elapsed = 0;
  }
  /** dt is seconds since the previous sample; null for the first sample. */
  update(a: Vec3, rawGyro: Vec3, dt: number | null, speed?: number) {
    if (dt !== null && dt > MAX_GAP_S)
      this.restart("calibrating", "Data gap. Hold still for 2 s to calibrate.");
    this.speedAge += dt ?? 0;
    if (speed !== undefined) {
      this.speed = speed;
      this.speedAge = 0;
    }
    if (!this.up) this.calibrate(a, rawGyro, dt, speed);
    else this.track(a, rawGyro, dt ?? 0);
  }
  corrected(w: Vec3): Vec3 {
    const b = this.gyroBias;
    return [w[0] - b[0], w[1] - b[1], w[2] - b[2]];
  }
  private calibrate(a: Vec3, w: Vec3, dt: number | null, speed?: number) {
    if (this.samples.length) this.elapsed += dt ?? 0;
    this.samples.push({ a, w, speed });
    const n = this.samples.length;
    if (this.elapsed < CALIBRATION_S - 1e-6 || n < MIN_CALIBRATION_SAMPLES)
      return;
    const stats = (kind: "a" | "w") => {
      const mean = [0, 1, 2].map(
        (i) => this.samples.reduce((s, q) => s + q[kind][i], 0) / n,
      ) as Vec3;
      const variance = this.samples.reduce(
        (s, q) =>
          s + mean.reduce((t, m, i) => t + (q[kind][i] - m) ** 2, 0) / n,
        0,
      );
      return { mean, std: Math.sqrt(variance) };
    };
    const accel = stats("a"),
      gyro = stats("w");
    if (
      gyro.std > STILL_GYRO_STD ||
      norm(gyro.mean) > STILL_GYRO_MEAN ||
      accel.std > STILL_ACCEL_STD ||
      Math.abs(norm(accel.mean) - G) > STILL_GRAVITY_ERROR ||
      this.samples.some((q) => Math.abs(q.speed ?? 0) > STILL_SPEED)
    ) {
      this.restart(
        "rejected",
        "Calibration rejected: motion or noise detected. Hold still for 2 s.",
      );
      return;
    }
    this.gyroBias = gyro.mean;
    this.up = unit(accel.mean);
    this.lastRate = this.corrected(w);
    this.status = "calibrated";
    this.message = "Calibrated from a stationary start.";
    this.mode = this.hasSpeed() ? "speed-aided" : "inertial-only";
    this.samples = [];
  }
  private hasSpeed() {
    return this.speed !== undefined && this.speedAge <= SPEED_HOLD_S;
  }
  private track(a: Vec3, rawGyro: Vec3, dt: number) {
    const w = this.corrected(rawGyro),
      p = this.lastRate;
    let u = rotate(
      this.up!,
      [(w[0] + p[0]) / 2, (w[1] + p[1]) / 2, (w[2] + p[2]) / 2],
      dt,
    );
    this.lastRate = w;
    const aided = this.hasSpeed(),
      v = aided ? this.speed! : 0;
    this.mode = aided ? "speed-aided" : "inertial-only";
    // Remove centripetal acceleration for travel along +X.
    const m: Vec3 = [a[0], a[1] - w[2] * v, a[2] + w[1] * v],
      error = Math.abs(norm(m) - G);
    const usable = aided
      ? error < SPEED_AIDED_ACCEL_ERROR
      : error < LOW_MOTION_ACCEL_ERROR && norm(w) < LOW_MOTION_GYRO;
    if (usable) {
      const k = Math.min(
          1,
          dt / (aided ? SPEED_AIDED_TAU_S : LOW_MOTION_TAU_S),
        ),
        t = unit(m);
      u = unit([
        u[0] + k * (t[0] - u[0]),
        u[1] + k * (t[1] - u[1]),
        u[2] + k * (t[2] - u[2]),
      ]);
    }
    this.up = u;
  }
}
