import {
  SENSOR_PROTOCOL_VERSION,
  type DataOrigin,
  type MotionSample,
  type MotionSession as ProtocolSession,
  type SpeedSample,
  type Vector3,
} from "@snowmate/sensor-protocol";
import {
  accelerationAt,
  angularVelocityAt,
  type ParsedLog,
} from "@snowmate/motion-log";
import {
  Pipeline,
  type MotionSession as LabRecording,
  type RecordedPacket,
  type TelemetryPacket,
  type Vec3,
} from "./engine";

/** The only boundary between lab packets and the product sensor protocol.
 * Both sides use SI units and integer microseconds, so no value is rescaled. */
const toVector = (v: Vec3): Vector3 => ({ x: v[0], y: v[1], z: v[2] });
const fromVector = (v: Vector3): Vec3 => [v.x, v.y, v.z];

export function toProtocolSample(p: TelemetryPacket): MotionSample {
  return {
    deviceId: p.deviceId,
    sequence: p.sequence,
    timestampUs: p.timestampUs,
    acceleration: toVector(p.accelerationMps2),
    angularVelocity: toVector(p.angularVelocityRadps),
  };
}
/** Lab packets are always simulated, so real measurements are refused. */
export function fromProtocolSample(
  s: MotionSample,
  context: { sessionId: string; origin: DataOrigin; batteryPercent: number },
): TelemetryPacket {
  if (context.origin !== "synthetic")
    throw new Error("Lab schema 0.2 accepts synthetic samples only");
  return {
    schema: "snowmate.lab/0.2",
    origin: "simulated",
    deviceId: s.deviceId,
    sessionId: context.sessionId,
    sequence: s.sequence,
    timestampUs: s.timestampUs,
    accelerationMps2: fromVector(s.acceleration),
    angularVelocityRadps: fromVector(s.angularVelocity),
    batteryPercent: context.batteryPercent,
    connection: "connected",
  };
}
/** Pod log sample for replay. Time starts at the first recorded sample. */
export function toRecordedPacket(log: ParsedLog, i: number): RecordedPacket {
  const { deviceId, sessionId, origin } = log.header;
  return {
    schema: "snowmate.lab-recorded/0.1",
    origin,
    deviceId,
    sessionId,
    sequence: log.sequence[i],
    timestampUs: log.timestampUs[i] - log.timestampUs[0],
    accelerationMps2: accelerationAt(log, i),
    angularVelocityRadps: angularVelocityAt(log, i),
  };
}
export function toProtocolSession(
  recording: LabRecording,
  context: { ownerId: string; startedAtUtc: string; endedAtUtc: string | null },
): {
  session: ProtocolSession;
  samples: MotionSample[];
  speeds: SpeedSample[];
} {
  const { config, id, stance, packets, calibration } = recording,
    pipeline = new Pipeline(config.hz, id, stance);
  for (const p of packets) pipeline.accept(p);
  const deviceId = packets[0]?.deviceId ?? "SIM-POD-01",
    timing = pipeline.timing;
  return {
    session: {
      id,
      ownerId: context.ownerId,
      protocolVersion: SENSOR_PROTOCOL_VERSION,
      origin: "synthetic",
      stance,
      startedAtUtc: context.startedAtUtc,
      endedAtUtc: context.endedAtUtc,
      units: { acceleration: "m/s2", angularVelocity: "rad/s", time: "us" },
      nodes: [
        {
          deviceId,
          placement: calibration.placement,
          frame: "board_xyz",
          nominalHz: config.hz,
          clock: {
            source: "monotonic",
            offsetUs: 0,
            driftPpm: null,
            uncertaintyUs: null,
          },
          calibration:
            pipeline.result.attitudeStatus === "calibrated"
              ? {
                  id: `${id}-stationary`,
                  revision: "lab-rules/0.2",
                  deviceId,
                  calibratedAtUtc: context.startedAtUtc,
                  firmwareVersion: "simulated",
                  placement: calibration.placement,
                  orientationQuaternion: { x: 0, y: 0, z: 0, w: 1 },
                  accelerationBias: toVector(calibration.accelerationBiasMps2),
                  gyroBias: toVector(pipeline.gyroBias),
                  gravityReferenceMps2: 9.80665,
                  status: "unverified",
                }
              : null,
          quality: {
            expectedSamples: pipeline.received + pipeline.missing,
            receivedSamples: pipeline.received,
            missingSamples: pipeline.missing,
            rejectedSamples: pipeline.rejected,
            measuredHz: timing.measuredHz,
            jitterRmsUs: timing.jitterRmsUs,
          },
        },
      ],
      simulation: {
        seed: config.seed,
        scenario: [...new Set(recording.events.map((e) => e.scenario))].join(
          ", ",
        ),
      },
    },
    samples: packets.map(toProtocolSample),
    speeds: packets.flatMap((p) =>
      p.speed
        ? [
            {
              timestampUs: p.timestampUs,
              forwardMps: p.speed.forwardMps,
              accuracyMps: null,
              source: "synthetic" as const,
            },
          ]
        : [],
    ),
  };
}
