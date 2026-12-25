/** Where the camera is and what it looks at. The same for both engines. */
import type { Ground } from "./ground";
import { along, type Ride } from "./ride";
import type { Camera } from "./types";
export interface View {
  eye: [number, number, number];
  aim: [number, number, number];
  /** Upright angle of the lens in degrees. */
  lens: number;
  /** Tilt into the turn in radians. Positive leans to the left. */
  tilt: number;
}
/** Metres behind the rider. */
const BACK = 6.6;
export function buildView(ride: Ride, ground: Ground) {
  const snow = (t: number) => {
      const m = ride.at(t);
      return ground.surface(m.x, m.z);
    },
    // Heights are worked out once: calm, and never inside the ground.
    under = along(ride, snow, 0.35),
    behind = along(
      ride,
      (t) => {
        const m = ride.at(t);
        let top = -Infinity;
        // The highest ground around the place where the camera will be
        for (const back of [BACK - 1.5, BACK, BACK + 1.5])
          for (const side of [-1.5, 0, 1.5])
            top = Math.max(
              top,
              ground.surface(
                m.x - m.cx * back + m.cz * side,
                m.z - m.cz * back - m.cx * side,
              ),
            );
        return Math.max(top + 1.7, ground.surface(m.x, m.z) + 2.7);
      },
      0.7,
    );
  return (t: number, camera: Camera, calm: boolean): View => {
    const m = ride.at(t),
      lean = calm ? 0 : Math.tanh(m.sway / 3);
    if (camera === "app") {
      // The App today: 120 m behind, at least 60 m above
      const x = m.x - m.cx * 120,
        z = m.z - m.cz * 120,
        y = snow(t);
      return {
        eye: [x, Math.max(y + 60, ground.height(x, z) + 25), z],
        aim: [m.x, y, m.z],
        lens: 36.87,
        tilt: 0,
      };
    }
    if (camera === "first")
      return {
        eye: [m.x - m.cx * 0.12, under(t) + 1.66 + m.lift, m.z - m.cz * 0.12],
        aim: [m.x + m.cx * 12, under(t + 1.2) - 0.7, m.z + m.cz * 12],
        lens: 84,
        tilt: 0.095 * lean,
      };
    return {
      eye: [m.x - m.cx * BACK, behind(t) + m.lift * 0.3, m.z - m.cz * BACK],
      aim: [m.x + m.cx * 5, under(t + 0.45) + 1.15, m.z + m.cz * 5],
      lens: 58,
      tilt: 0.05 * lean,
    };
  };
}
