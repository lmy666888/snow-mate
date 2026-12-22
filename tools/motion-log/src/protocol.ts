import {
  SENSOR_PROTOCOL_VERSION,
  type MotionSample,
  type MotionSession,
  type RidingStance,
  type Vector3,
} from "@snowmate/sensor-protocol";
import {
  accelerationAt,
  angularVelocityAt,
  STANDARD_GRAVITY,
  type ParsedLog,
  type Triple,
} from "./parse";
import { qualityReport } from "./report";

const vector = (v: Triple): Vector3 => ({ x: v[0], y: v[1], z: v[2] });

export function toMotionSample(log: ParsedLog, i: number): MotionSample {
  return {
    deviceId: log.header.deviceId,
    sequence: log.sequence[i],
    timestampUs: log.timestampUs[i],
    acceleration: vector(accelerationAt(log, i)),
    angularVelocity: vector(angularVelocityAt(log, i)),
  };
}
/** The pod has no calendar clock and does not know its rider, so the caller
 * must supply these facts instead of having them invented. */
export function toMotionSession(
  log: ParsedLog,
  context: { ownerId: string; startedAtUtc: string; stance: RidingStance },
): MotionSession {
  const { header } = log,
    started = new Date(context.startedAtUtc);
  if (Number.isNaN(started.getTime()))
    throw new Error("startedAtUtc is not a valid time");
  const report = qualityReport(log),
    id = `${header.deviceId}-${header.sessionId}`,
    startedAtUtc = started.toISOString();
  return {
    id,
    ownerId: context.ownerId,
    protocolVersion: SENSOR_PROTOCOL_VERSION,
    origin: header.origin,
    stance: context.stance,
    startedAtUtc,
    endedAtUtc: new Date(
      started.getTime() + report.durationSeconds * 1000,
    ).toISOString(),
    units: { acceleration: "m/s2", angularVelocity: "rad/s", time: "us" },
    nodes: [
      {
        deviceId: header.deviceId,
        placement: header.placement,
        // Mounting was not measured, so samples stay in the sensor's axes.
        frame: "sensor_xyz",
        nominalHz: header.nominalHz,
        clock: {
          source: "monotonic",
          offsetUs: log.count ? -log.timestampUs[0] || 0 : 0,
          driftPpm: null,
          uncertaintyUs: null,
        },
        calibration: report.still
          ? {
              id: `${id}-still`,
              revision: "motion-log/1",
              deviceId: header.deviceId,
              calibratedAtUtc: startedAtUtc,
              firmwareVersion: header.firmwareVersion,
              placement: header.placement,
              orientationQuaternion: { x: 0, y: 0, z: 0, w: 1 },
              // One resting pose cannot separate accelerometer bias from tilt.
              accelerationBias: { x: 0, y: 0, z: 0 },
              gyroBias: vector(
                report.still.gyroDps.mean.map(
                  (v) => (v * Math.PI) / 180,
                ) as Triple,
              ),
              gravityReferenceMps2: STANDARD_GRAVITY,
              status: "unverified",
            }
          : null,
        quality: {
          expectedSamples: report.received + report.missing,
          receivedSamples: report.received,
          missingSamples: report.missing,
          rejectedSamples: 0,
          measuredHz: report.measuredHz,
          jitterRmsUs: report.jitterRmsUs,
        },
      },
    ],
  };
}
