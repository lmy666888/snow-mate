import { SimulatedSensorProvider } from "@snowmate/hardware-lab/src/engine";
import { STANDARD_GRAVITY } from "@snowmate/motion-log";

export const HZ = 200,
  FIELDS = 7;
const ACCEL = 32768 / (16 * STANDARD_GRAVITY),
  GYRO = ((180 / Math.PI) * 32768) / 2000;

/** The lab's carving simulator as raw ICM-45686 readings: still for a while,
 * then alternating turns. Per sample: accel XYZ, gyro XYZ, temperature. */
export function carvingInput(seconds: number, stillSeconds = 12): Int16Array {
  const provider = new SimulatedSensorProvider(
      { hz: HZ, seed: 7, noise: 0.05, drift: 0, loss: 0 },
      "FIRMWARE-SIM",
    ),
    count = Math.ceil(seconds * HZ),
    out = new Int16Array(count * FIELDS),
    raw = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));
  provider.connect();
  for (let i = 0; i < count; i++) {
    const t = i / HZ - stillSeconds;
    provider.scenario =
      t < 0
        ? "Stationary"
        : Math.floor(t / 2) % 2
          ? "Right carving turn"
          : "Left carving turn";
    const p = provider.next()!;
    for (let axis = 0; axis < 3; axis++) {
      out[i * FIELDS + axis] = raw(p.accelerationMps2[axis] * ACCEL);
      out[i * FIELDS + 3 + axis] = raw(p.angularVelocityRadps[axis] * GYRO);
    }
    out[i * FIELDS + 6] = -30; // 10 °C
  }
  return out;
}
