import type {
  DataOrigin,
  NodePlacement,
  RidingStance,
} from "@snowmate/sensor-protocol";
import {
  AttitudeEstimator,
  attitudeLimitations,
  type AttitudeMode,
  type AttitudeStatus,
} from "./attitude";
import { SampleClock } from "./timing";
import { balancedCarve, GRAVITY_MPS2 } from "./turn-model";

/** Lab-only schema. SI units; sensor frame +X forward, +Y left, +Z up.
 * Acceleration includes gravity. Timestamps are session-relative monotonic
 * integer microseconds. */
export type Vec3 = [number, number, number];
export type Stance = RidingStance;
export type Edge = "toe" | "heel" | "flat";
export type Scenario =
  | "Stationary"
  | "Straight skiing"
  | "Left carving turn"
  | "Right carving turn"
  | "Braking"
  | "Irregular motion";
export const scenarios: Scenario[] = [
  "Stationary",
  "Straight skiing",
  "Left carving turn",
  "Right carving turn",
  "Braking",
  "Irregular motion",
];
export interface DeviceConnection {
  state: "disconnected" | "connected";
  deviceId: string;
  transport: "simulation" | "ble-proposed";
}
export interface TelemetryPacket {
  schema: "snowmate.lab/0.2";
  origin: "simulated";
  deviceId: string;
  sessionId: string;
  sequence: number;
  timestampUs: number;
  accelerationMps2: Vec3;
  angularVelocityRadps: Vec3;
  batteryPercent: number;
  connection: "connected";
  /** Forward speed along the board, when an external reference exists. */
  speed?: { source: "simulated"; forwardMps: number };
  gps?: {
    source: "phone";
    latitudeDeg: number;
    longitudeDeg: number;
    accuracyM: number;
  };
}
/** A sample imported from a pod log. A separate type and schema, so measured
 * and simulated packets can never stand in for each other. */
export interface RecordedPacket {
  schema: "snowmate.lab-recorded/0.1";
  origin: Exclude<DataOrigin, "real_verified">;
  deviceId: string;
  sessionId: string;
  sequence: number;
  timestampUs: number;
  accelerationMps2: Vec3;
  angularVelocityRadps: Vec3;
}
export type MotionPacket = TelemetryPacket | RecordedPacket;
export interface SensorCalibration {
  status: "unvalidated";
  accelerationBiasMps2: Vec3;
  gyroBiasRadps: Vec3;
  /** The simulated kinematics are those of a board-fixed sensor. */
  placement: NodePlacement;
}
export interface SensorProvider {
  connection: DeviceConnection;
  connect(): void;
  disconnect(): void;
  next(): TelemetryPacket | null;
}
/** Contract only; no Bluetooth implementation or permission requests. */
export interface FutureBleAdapter {
  connect(deviceId: string): Promise<void>;
  subscribe(onPacket: (packet: unknown) => void): () => void;
  disconnect(): Promise<void>;
  firmwareVersion: string;
  schemaVersion: string;
}
export interface Config {
  /** 200 is the pod's rate, used for firmware simulation input. */
  hz: 25 | 50 | 100 | 200;
  seed: number;
  noise: number;
  drift: number;
  loss: number;
  /** Attach the simulated forward speed to packets. */
  speedReference?: boolean;
}
const SIMULATED_SPEED_MPS = 10;
const SIMULATED_EDGE_RAD = 0.6;
export class SimulatedSensorProvider implements SensorProvider {
  connection: DeviceConnection = {
    state: "disconnected",
    deviceId: "SIM-POD-01",
    transport: "simulation",
  };
  sequence = 0;
  scenario: Scenario = "Stationary";
  private randomState: number;
  private roll = 0;
  private rollRate = 0;
  get trueRollDeg() {
    return (this.roll * 180) / Math.PI;
  }
  constructor(
    public config: Config,
    public sessionId: string,
  ) {
    this.randomState = config.seed >>> 0;
  }
  connect() {
    this.connection.state = "connected";
  }
  disconnect() {
    this.connection.state = "disconnected";
  }
  private random() {
    this.randomState =
      (Math.imul(1664525, this.randomState) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }
  /** Critically damped approach to the scenario's edge angle, so roll rate and
   * angle stay consistent when scenarios change. */
  private advanceRoll(t: number) {
    const side =
        this.scenario === "Left carving turn"
          ? -1
          : this.scenario === "Right carving turn"
            ? 1
            : 0,
      target = side * SIMULATED_EDGE_RAD * (0.9 + 0.1 * Math.sin(t * 2)),
      dt = 1 / this.config.hz,
      w = 4,
      x = this.roll - target,
      q = this.rollRate + w * x,
      decay = Math.exp(-w * dt);
    this.roll = target + (x + q * dt) * decay;
    this.rollRate = (this.rollRate - w * q * dt) * decay;
    if (
      side === 0 &&
      Math.abs(this.roll) < 1e-5 &&
      Math.abs(this.rollRate) < 1e-5
    )
      this.roll = this.rollRate = 0;
  }
  next(): TelemetryPacket | null {
    const sequence = this.sequence++,
      t = sequence / this.config.hz;
    // The simulated board keeps moving while the link is down.
    this.advanceRoll(t);
    // Sequence/time advance across outages: the receiver can observe missing samples after recovery.
    if (this.connection.state !== "connected") return null;
    const lost = this.random() < this.config.loss;
    const carve = balancedCarve(this.roll, this.rollRate, SIMULATED_SPEED_MPS);
    let a = carve.acceleration,
      g = carve.angularVelocity;
    const add = (v: Vec3, d: Vec3): Vec3 => [
      v[0] + d[0],
      v[1] + d[1],
      v[2] + d[2],
    ];
    const vibration = Math.sin(t * 19) * 0.18;
    if (this.scenario === "Straight skiing")
      a = add(a, [0.25 * Math.sin(t * 2), vibration, vibration]);
    if (this.scenario.includes("carving"))
      a = add(a, [0.1 * Math.sin(t), 0, 0]);
    if (this.scenario === "Braking") {
      a = add(a, [-3 - 0.4 * Math.sin(t * 3), 0.1 * Math.sin(t), 0]);
      g = add(g, [0, 0.12 * Math.sin(t * 2), 0]);
    }
    if (this.scenario === "Irregular motion") {
      a = add(a, [
        2 * Math.sin(t * 11),
        3 * Math.sin(t * 7),
        2 * Math.cos(t * 13),
      ]);
      g = add(g, [
        1.5 * Math.sin(t * 5),
        1.1 * Math.cos(t * 9),
        1.3 * Math.sin(t * 6),
      ]);
    }
    a = a.map((v) => v + (this.random() - 0.5) * 2 * this.config.noise) as Vec3;
    g = g.map(
      (v) =>
        v +
        (this.random() - 0.5) * 0.1 * this.config.noise +
        t * this.config.drift,
    ) as Vec3;
    if (lost) return null;
    return {
      schema: "snowmate.lab/0.2",
      origin: "simulated",
      deviceId: this.connection.deviceId,
      sessionId: this.sessionId,
      sequence,
      timestampUs: Math.round((sequence * 1e6) / this.config.hz),
      accelerationMps2: a,
      angularVelocityRadps: g,
      batteryPercent: Math.max(0, 100 - t / 360),
      connection: "connected",
      ...(this.config.speedReference
        ? {
            speed: {
              source: "simulated" as const,
              // Speed changes are instantaneous; the stop follows the edge release.
              forwardMps:
                this.scenario === "Stationary" && this.roll === 0
                  ? 0
                  : SIMULATED_SPEED_MPS,
            },
          }
        : {}),
    };
  }
}
const vector = (v: unknown): v is Vec3 =>
  Array.isArray(v) &&
  v.length === 3 &&
  [0, 1, 2].every((i) => typeof v[i] === "number" && Number.isFinite(v[i]));
const validSample = (p: MotionPacket) =>
  typeof p.deviceId === "string" &&
  p.deviceId.length > 0 &&
  typeof p.sessionId === "string" &&
  p.sessionId.length > 0 &&
  Number.isSafeInteger(p.sequence) &&
  p.sequence >= 0 &&
  Number.isSafeInteger(p.timestampUs) &&
  p.timestampUs >= 0 &&
  vector(p.accelerationMps2) &&
  vector(p.angularVelocityRadps);
export function validateRecordedPacket(
  value: unknown,
): value is RecordedPacket {
  if (!value || typeof value !== "object") return false;
  const p = value as RecordedPacket;
  return (
    p.schema === "snowmate.lab-recorded/0.1" &&
    (p.origin === "real_unverified" || p.origin === "synthetic") &&
    validSample(p)
  );
}
export function validatePacket(value: unknown): value is TelemetryPacket {
  if (!value || typeof value !== "object") return false;
  const p = value as TelemetryPacket;
  const gps = p.gps;
  return (
    p.schema === "snowmate.lab/0.2" &&
    p.origin === "simulated" &&
    validSample(p) &&
    Number.isFinite(p.batteryPercent) &&
    p.batteryPercent >= 0 &&
    p.batteryPercent <= 100 &&
    p.connection === "connected" &&
    (p.speed === undefined ||
      (p.speed !== null &&
        p.speed.source === "simulated" &&
        Number.isFinite(p.speed.forwardMps) &&
        Math.abs(p.speed.forwardMps) <= 60)) &&
    (gps === undefined ||
      (gps !== null &&
        gps.source === "phone" &&
        Number.isFinite(gps.latitudeDeg) &&
        Math.abs(gps.latitudeDeg) <= 90 &&
        Number.isFinite(gps.longitudeDeg) &&
        Math.abs(gps.longitudeDeg) <= 180 &&
        Number.isFinite(gps.accuracyM) &&
        gps.accuracyM >= 0))
  );
}
export interface MotionAnalysisResult {
  accelerationMagnitude: number;
  angularMagnitude: number;
  /** Relative to horizontal, not to the snow surface. Null until calibrated. */
  rollFromHorizontalDeg: number | null;
  pitchFromHorizontalDeg: number | null;
  attitudeMode: AttitudeMode | null;
  attitudeStatus: AttitudeStatus;
  attitudeMessage: string;
  /** Null without a calibrated attitude and a known stance. */
  edge: Edge | null;
  yawDeg: number;
  classification: string;
  turns: number;
  windowSamples: number;
}
const magnitude = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const FLAT_DEG = 5;
/** Positive roll lowers the right edge: toe side for Regular, heel for Goofy. */
export function edgeFor(
  rollDeg: number | null,
  stance: Stance | null,
): Edge | null {
  if (rollDeg === null || stance === null) return null;
  if (Math.abs(rollDeg) < FLAT_DEG) return "flat";
  return rollDeg > 0 === (stance === "Regular") ? "toe" : "heel";
}
export class Pipeline {
  buffer: MotionPacket[] = [];
  received = 0;
  missing = 0;
  rejected = 0;
  turns = 0;
  private last?: MotionPacket;
  private turn = "";
  private yaw = 0;
  private attitude = new AttitudeEstimator();
  get gyroBias(): Vec3 {
    return this.attitude.gyroBias;
  }
  result: MotionAnalysisResult = {
    accelerationMagnitude: 0,
    angularMagnitude: 0,
    rollFromHorizontalDeg: null,
    pitchFromHorizontalDeg: null,
    attitudeMode: null,
    attitudeStatus: this.attitude.status,
    attitudeMessage: this.attitude.message,
    edge: null,
    yawDeg: 0,
    classification: "No samples",
    turns: 0,
    windowSamples: 0,
  };
  private clock: SampleClock;
  get timing() {
    return this.clock.quality();
  }
  constructor(
    public hz: number,
    public sessionId: string,
    public stance: Stance | null = null,
    /** Only packets of this origin are accepted. */
    public origin: MotionPacket["origin"] = "simulated",
  ) {
    this.clock = new SampleClock(hz);
  }
  accept(value: unknown) {
    if (
      !(validatePacket(value) || validateRecordedPacket(value)) ||
      value.origin !== this.origin ||
      value.sessionId !== this.sessionId ||
      (this.last && value.deviceId !== this.last.deviceId) ||
      !this.clock.accepts(value.sequence, value.timestampUs)
    ) {
      this.rejected++;
      return false;
    }
    const p = value;
    this.clock.add(p.sequence, p.timestampUs);
    this.missing += this.last
      ? p.sequence - this.last.sequence - 1
      : p.sequence;
    const dt = this.last ? (p.timestampUs - this.last.timestampUs) / 1e6 : null;
    this.attitude.update(
      p.accelerationMps2,
      p.angularVelocityRadps,
      dt,
      "speed" in p ? p.speed?.forwardMps : undefined,
    );
    const up = this.attitude.up;
    // Rotation about vertical once attitude is known, otherwise about sensor Z.
    const turnRate = (q: MotionPacket) => {
      const w = this.attitude.corrected(q.angularVelocityRadps);
      return up ? w[0] * up[0] + w[1] * up[1] + w[2] * up[2] : w[2];
    };
    // Never integrate through a long missing interval; yaw is illustrative only.
    this.yaw += turnRate(p) * Math.min(dt ?? 0, 2 / this.hz);
    this.last = p;
    this.received++;
    this.buffer.push(p);
    if (this.buffer.length > this.hz * 5) this.buffer.shift();
    let first = this.buffer.length - 1;
    while (
      first > 0 &&
      this.buffer[first - 1].timestampUs >= p.timestampUs - 500_000
    )
      first--;
    const window = this.buffer.slice(first);
    const average = (value: (q: MotionPacket) => number) =>
      window.reduce((s, q) => s + value(q), 0) / window.length;
    const ax = average((q) => q.accelerationMps2[0]),
      ay = average((q) => q.accelerationMps2[1]),
      yawRate = average(turnRate);
    // A balanced carve loads the base normally, so magnitude alone says nothing
    // about irregularity. In-plane fluctuation stays near zero while carving.
    const inPlane = average(
      (q) =>
        (q.accelerationMps2[0] - ax) ** 2 + (q.accelerationMps2[1] - ay) ** 2,
    );
    const rotation = Math.sqrt(
      average(
        (q) => magnitude(this.attitude.corrected(q.angularVelocityRadps)) ** 2,
      ),
    );
    const gravityError = average(
      (q) => (magnitude(q.accelerationMps2) - GRAVITY_MPS2) ** 2,
    );
    let label = "Straight / low motion";
    if (inPlane > 1 && rotation > 0.75) label = "Irregular motion";
    else if (ax < -1.5) label = "Braking";
    else if (Math.abs(yawRate) > 0.3)
      label = yawRate > 0 ? "Left turn" : "Right turn";
    else if (rotation < 0.06 && Math.abs(ax) < 0.1 && gravityError < 0.015)
      label = "Stationary";
    const turn = label.endsWith("turn") ? label : "";
    if (turn && turn !== this.turn) this.turns++;
    this.turn = turn;
    const degrees = 180 / Math.PI,
      roll = up ? Math.atan2(up[1], up[2]) * degrees : null;
    this.result = {
      accelerationMagnitude: magnitude(p.accelerationMps2),
      angularMagnitude: magnitude(p.angularVelocityRadps),
      rollFromHorizontalDeg: roll,
      pitchFromHorizontalDeg: up
        ? Math.atan2(-up[0], Math.hypot(up[1], up[2])) * degrees
        : null,
      attitudeMode: this.attitude.mode,
      attitudeStatus: this.attitude.status,
      attitudeMessage: this.attitude.message,
      edge: edgeFor(roll, this.stance),
      yawDeg: this.yaw * degrees,
      classification: label,
      turns: this.turns,
      windowSamples: window.length,
    };
    return true;
  }
  summary() {
    return {
      received: this.received,
      missing: this.missing,
      rejected: this.rejected,
      timing: this.timing,
      turns: this.turns,
      durationSeconds: (this.last?.timestampUs ?? 0) / 1e6,
      origin: this.origin,
      algorithm: "lab-rules/0.2",
      validated: false,
      attitudeMode: this.result.attitudeMode,
      limitations: attitudeLimitations,
    };
  }
}
export interface MotionSession {
  schema: "snowmate.lab-session/0.2";
  id: string;
  origin: "simulated";
  config: Config;
  stance: Stance;
  calibration: SensorCalibration;
  limitations: string[];
  packets: TelemetryPacket[];
  events: { sequence: number; scenario: Scenario; connection: string }[];
  ended: boolean;
}
export class LabSession {
  provider: SimulatedSensorProvider;
  pipeline: Pipeline;
  running = false;
  recording = false;
  session: MotionSession;
  constructor(config: Config, id = "sim-session", stance: Stance = "Regular") {
    this.provider = new SimulatedSensorProvider(config, id);
    this.pipeline = new Pipeline(config.hz, id, stance);
    this.session = {
      schema: "snowmate.lab-session/0.2",
      id,
      origin: "simulated",
      config: { ...config },
      stance,
      limitations: attitudeLimitations,
      calibration: {
        status: "unvalidated",
        accelerationBiasMps2: [0, 0, 0],
        gyroBiasRadps: [0, 0, 0],
        placement: "board",
      },
      packets: [],
      events: [],
      ended: false,
    };
  }
  scenario(value: Scenario) {
    this.provider.scenario = value;
    this.event();
  }
  event() {
    this.session.events.push({
      sequence: this.provider.sequence,
      scenario: this.provider.scenario,
      connection: this.provider.connection.state,
    });
  }
  start() {
    if (this.session.ended) return;
    this.provider.connect();
    this.running = true;
    this.event();
  }
  pause() {
    this.running = false;
  }
  resume() {
    if (!this.session.ended) this.running = true;
  }
  finish() {
    this.running = false;
    this.recording = false;
    this.session.ended = true;
  }
  tick() {
    if (!this.running || this.session.ended) return;
    const p = this.provider.next();
    const accepted = p && this.pipeline.accept(p);
    this.session.calibration.gyroBiasRadps = this.pipeline.gyroBias;
    if (accepted && this.recording) {
      if (this.session.packets.length >= 60000) {
        this.finish();
        return;
      }
      this.session.packets.push(p);
      if (this.session.packets.length >= 60000) this.finish();
    }
  }
  newPipeline() {
    const { config, id, stance } = this.session;
    return new Pipeline(config.hz, id, stance);
  }
  replay() {
    const pipeline = this.newPipeline();
    for (const p of this.session.packets) pipeline.accept(p);
    return pipeline;
  }
}
export function exportJSON(session: MotionSession) {
  return JSON.stringify(session, null, 2);
}
export function exportCSV(session: MotionSession) {
  return [
    "schema,origin,deviceId,sessionId,sequence,timestampUs,ax_mps2,ay_mps2,az_mps2,gx_radps,gy_radps,gz_radps,batteryPercent,connection,forwardSpeedMps,latitudeDeg,longitudeDeg,accuracyM",
    ...session.packets.map((p) =>
      [
        p.schema,
        p.origin,
        p.deviceId,
        p.sessionId,
        p.sequence,
        p.timestampUs,
        ...p.accelerationMps2,
        ...p.angularVelocityRadps,
        p.batteryPercent,
        p.connection,
        p.speed?.forwardMps ?? "",
        p.gps?.latitudeDeg ?? "",
        p.gps?.longitudeDeg ?? "",
        p.gps?.accuracyM ?? "",
      ]
        .map((v) => `"${String(v).replaceAll('"', '""')}"`)
        .join(","),
    ),
  ].join("\n");
}
