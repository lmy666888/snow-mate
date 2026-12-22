/** Test-only truth generator, written independently of the simulator's turn model. */
export const G = 9.80665;
export const DEG = Math.PI / 180;
export type V3 = [number, number, number];
export function idealCarve(phi: number, phiDot: number, v: number) {
  const psiDot = (-G * Math.tan(phi)) / v;
  const gyro: V3 = [phiDot, psiDot * Math.sin(phi), psiDot * Math.cos(phi)];
  const accel: V3 = [
    0,
    Math.cos(phi) * v * psiDot + Math.sin(phi) * G,
    -Math.sin(phi) * v * psiDot + Math.cos(phi) * G,
  ];
  return { gyro, accel };
}
export function random(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(seed: number) {
  const r = random(seed);
  return () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}
export function packet(
  sequence: number,
  seconds: number,
  accel: V3,
  gyro: V3,
  forwardMps?: number,
) {
  return {
    schema: "snowmate.lab/0.2",
    origin: "simulated",
    deviceId: "pod",
    sessionId: "test",
    sequence,
    timestampUs: Math.round(seconds * 1e6),
    accelerationMps2: accel,
    angularVelocityRadps: gyro,
    batteryPercent: 50,
    connection: "connected",
    ...(forwardMps === undefined
      ? {}
      : { speed: { source: "simulated", forwardMps } }),
  };
}
