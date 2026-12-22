import type { Vec3 } from "./engine";
export const GRAVITY_MPS2 = 9.80665;
/** Ideal balanced carve, board frame +X nose, +Y left, +Z up.
 * phi is roll about +X relative to horizontal; phi > 0 lowers the right edge.
 * Balance requires tan(phi) = -v * yawRate / g, so a left turn has phi < 0 and
 * the specific force stays normal to the base (ay = 0) at every edge angle. */
export function balancedCarve(phi: number, phiDot: number, speedMps: number) {
  const g = GRAVITY_MPS2,
    yawRate = (-g * Math.tan(phi)) / speedMps,
    s = Math.sin(phi),
    c = Math.cos(phi);
  const angularVelocity: Vec3 = [phiDot, yawRate * s, yawRate * c];
  const acceleration: Vec3 = [
    0,
    c * speedMps * yawRate + s * g,
    -s * speedMps * yawRate + c * g,
  ];
  return { acceleration, angularVelocity, yawRate };
}
