/** Lab-only schema. SI units; sensor frame +X forward, +Y left, +Z up.
 * Acceleration includes gravity. Timestamps are session-relative monotonic ms. */
export type Vec3 = [number, number, number];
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
  schema: "snowmate.lab/0.1";
  origin: "simulated";
  deviceId: string;
  sessionId: string;
  sequence: number;
  timestampMs: number;
  accelerationMps2: Vec3;
  angularVelocityRadps: Vec3;
  batteryPercent: number;
  connection: "connected";
  gps?: {
    source: "phone";
    latitudeDeg: number;
    longitudeDeg: number;
    accuracyM: number;
  };
}
export interface SensorCalibration {
  status: "unvalidated";
  accelerationBiasMps2: Vec3;
  gyroBiasRadps: Vec3;
  placement: "boot-or-lower-leg-concept";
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
  hz: 25 | 50 | 100;
  seed: number;
  noise: number;
  drift: number;
  loss: number;
}
export class SimulatedSensorProvider implements SensorProvider {
  connection: DeviceConnection = {
    state: "disconnected",
    deviceId: "SIM-POD-01",
    transport: "simulation",
  };
  sequence = 0;
  scenario: Scenario = "Stationary";
  private randomState: number;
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
  next(): TelemetryPacket | null {
    const sequence = this.sequence++,
      t = sequence / this.config.hz;
    // Sequence/time advance across outages: the receiver can observe missing samples after recovery.
    if (this.connection.state !== "connected") return null;
    const lost = this.random() < this.config.loss;
    let a: Vec3 = [0, 0, 9.80665],
      g: Vec3 = [0, 0, 0];
    const vibration = Math.sin(t * 19) * 0.18;
    if (this.scenario === "Straight skiing")
      a = [0.25 * Math.sin(t * 2), vibration, 9.80665 + vibration];
    if (this.scenario.includes("carving")) {
      const sign = this.scenario === "Left carving turn" ? 1 : -1;
      const roll = sign * 0.32 * (0.8 + 0.2 * Math.sin(t * 2));
      a = [
        0.1 * Math.sin(t),
        9.80665 * Math.sin(roll),
        9.80665 * Math.cos(roll),
      ];
      g = [sign * 0.128 * Math.cos(t * 2), 0, sign * (0.6 + 0.1 * Math.sin(t))];
    }
    if (this.scenario === "Braking") {
      a = [-3 - 0.4 * Math.sin(t * 3), 0.1 * Math.sin(t), 9.80665];
      g = [0, 0.12 * Math.sin(t * 2), 0];
    }
    if (this.scenario === "Irregular motion") {
      a = [
        2 * Math.sin(t * 11),
        3 * Math.sin(t * 7),
        9.80665 + 2 * Math.cos(t * 13),
      ];
      g = [1.5 * Math.sin(t * 5), 1.1 * Math.cos(t * 9), 1.3 * Math.sin(t * 6)];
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
      schema: "snowmate.lab/0.1",
      origin: "simulated",
      deviceId: this.connection.deviceId,
      sessionId: this.sessionId,
      sequence,
      timestampMs: t * 1000,
      accelerationMps2: a,
      angularVelocityRadps: g,
      batteryPercent: Math.max(0, 100 - t / 360),
      connection: "connected",
    };
  }
}
const vector = (v: unknown): v is Vec3 =>
  Array.isArray(v) &&
  v.length === 3 &&
  [0, 1, 2].every((i) => typeof v[i] === "number" && Number.isFinite(v[i]));
export function validatePacket(value: unknown): value is TelemetryPacket {
  if (!value || typeof value !== "object") return false;
  const p = value as TelemetryPacket;
  const gps = p.gps;
  return (
    p.schema === "snowmate.lab/0.1" &&
    p.origin === "simulated" &&
    typeof p.deviceId === "string" &&
    p.deviceId.length > 0 &&
    typeof p.sessionId === "string" &&
    p.sessionId.length > 0 &&
    Number.isSafeInteger(p.sequence) &&
    p.sequence >= 0 &&
    Number.isFinite(p.timestampMs) &&
    p.timestampMs >= 0 &&
    vector(p.accelerationMps2) &&
    vector(p.angularVelocityRadps) &&
    Number.isFinite(p.batteryPercent) &&
    p.batteryPercent >= 0 &&
    p.batteryPercent <= 100 &&
    p.connection === "connected" &&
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
  rollDeg: number;
  pitchDeg: number;
  yawDeg: number;
  classification: string;
  turns: number;
  windowSamples: number;
}
const magnitude = (v: Vec3) => Math.hypot(...v);
export class Pipeline {
  buffer: TelemetryPacket[] = [];
  received = 0;
  missing = 0;
  rejected = 0;
  turns = 0;
  private last?: TelemetryPacket;
  private turn = "";
  private yaw = 0;
  result: MotionAnalysisResult = {
    accelerationMagnitude: 0,
    angularMagnitude: 0,
    rollDeg: 0,
    pitchDeg: 0,
    yawDeg: 0,
    classification: "No samples",
    turns: 0,
    windowSamples: 0,
  };
  constructor(
    public hz: number,
    public sessionId: string,
  ) {}
  accept(value: unknown) {
    if (
      !validatePacket(value) ||
      value.sessionId !== this.sessionId ||
      (this.last &&
        (value.deviceId !== this.last.deviceId ||
          value.sequence <= this.last.sequence ||
          value.timestampMs <= this.last.timestampMs))
    ) {
      this.rejected++;
      return false;
    }
    const p = value;
    const expectedMs = (p.sequence * 1000) / this.hz;
    if (Math.abs(p.timestampMs - expectedMs) > (1000 / this.hz) * 0.25) {
      this.rejected++;
      return false;
    }
    this.missing += this.last
      ? p.sequence - this.last.sequence - 1
      : p.sequence;
    const dt = this.last
      ? Math.min((p.timestampMs - this.last.timestampMs) / 1000, 2 / this.hz)
      : 0;
    // Never integrate through a long missing interval; yaw is illustrative only.
    this.yaw += p.angularVelocityRadps[2] * dt;
    this.last = p;
    this.received++;
    this.buffer.push(p);
    if (this.buffer.length > this.hz * 5) this.buffer.shift();
    const window = this.buffer.filter(
      (q) => q.timestampMs >= p.timestampMs - 500,
    );
    const mean = (
      axis: number,
      kind: "accelerationMps2" | "angularVelocityRadps",
    ) => window.reduce((s, q) => s + q[kind][axis], 0) / window.length;
    const a: Vec3 = [
      mean(0, "accelerationMps2"),
      mean(1, "accelerationMps2"),
      mean(2, "accelerationMps2"),
    ];
    const gz = mean(2, "angularVelocityRadps");
    const variance =
      window.reduce(
        (s, q) => s + (magnitude(q.accelerationMps2) - 9.80665) ** 2,
        0,
      ) / window.length;
    let label = "Straight / low motion";
    if (variance > 1.6 && magnitude(p.angularVelocityRadps) > 0.75)
      label = "Irregular motion";
    else if (a[0] < -1.5) label = "Braking";
    else if (Math.abs(gz) > 0.3 && Math.abs(a[1]) > 1)
      label = gz > 0 ? "Left turn" : "Right turn";
    else if (
      magnitude(p.angularVelocityRadps) < 0.06 &&
      Math.abs(a[0]) < 0.1 &&
      variance < 0.015
    )
      label = "Stationary";
    const turn = label.endsWith("turn") ? label : "";
    if (turn && turn !== this.turn) this.turns++;
    this.turn = turn;
    this.result = {
      accelerationMagnitude: magnitude(p.accelerationMps2),
      angularMagnitude: magnitude(p.angularVelocityRadps),
      rollDeg: (Math.atan2(a[1], a[2]) * 180) / Math.PI,
      pitchDeg: (Math.atan2(-a[0], Math.hypot(a[1], a[2])) * 180) / Math.PI,
      yawDeg: (this.yaw * 180) / Math.PI,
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
      turns: this.turns,
      durationSeconds: (this.last?.timestampMs ?? 0) / 1000,
      origin: "simulated",
      algorithm: "lab-rules/0.1",
      validated: false,
    };
  }
}
export interface MotionSession {
  schema: "snowmate.lab-session/0.1";
  id: string;
  origin: "simulated";
  config: Config;
  calibration: SensorCalibration;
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
  constructor(config: Config, id = "sim-session") {
    this.provider = new SimulatedSensorProvider(config, id);
    this.pipeline = new Pipeline(config.hz, id);
    this.session = {
      schema: "snowmate.lab-session/0.1",
      id,
      origin: "simulated",
      config: { ...config },
      calibration: {
        status: "unvalidated",
        accelerationBiasMps2: [0, 0, 0],
        gyroBiasRadps: [0, 0, 0],
        placement: "boot-or-lower-leg-concept",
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
    if (p && this.pipeline.accept(p) && this.recording) {
      if (this.session.packets.length >= 60000) {
        this.finish();
        return;
      }
      this.session.packets.push(p);
      if (this.session.packets.length >= 60000) this.finish();
    }
  }
  replay() {
    const pipeline = new Pipeline(this.session.config.hz, this.session.id);
    for (const p of this.session.packets) pipeline.accept(p);
    return pipeline;
  }
}
export function exportJSON(session: MotionSession) {
  return JSON.stringify(session, null, 2);
}
export function exportCSV(session: MotionSession) {
  return [
    "schema,origin,deviceId,sessionId,sequence,timestampMs,ax_mps2,ay_mps2,az_mps2,gx_radps,gy_radps,gz_radps,batteryPercent,connection,latitudeDeg,longitudeDeg,accuracyM",
    ...session.packets.map((p) =>
      [
        p.schema,
        p.origin,
        p.deviceId,
        p.sessionId,
        p.sequence,
        p.timestampMs,
        ...p.accelerationMps2,
        ...p.angularVelocityRadps,
        p.batteryPercent,
        p.connection,
        p.gps?.latitudeDeg ?? "",
        p.gps?.longitudeDeg ?? "",
        p.gps?.accuracyM ?? "",
      ]
        .map((v) => `"${String(v).replaceAll('"', '""')}"`)
        .join(","),
    ),
  ].join("\n");
}
