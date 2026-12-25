/** Where the camera is and what it looks at. */
import type { LandMesh } from "@snowmate/ride-track";
import type { Camera } from "../messages";
import type { Piece } from "./ride";
type P3 = [number, number, number];
export interface Shot {
  look: P3;
  /** Direction of view, clockwise from north, in radians. */
  bearing: number;
  /** 0 looks straight down, a right angle looks level. */
  pitch: number;
  /** Metres between the camera and what it looks at. */
  distance: number;
  /** Upright angle of the lens in degrees. */
  lens: number;
  /** Tilt into the turn in radians. Positive leans to the left. */
  tilt: number;
}
/** Metres behind the rider. */
const BACK = 6.6;
export function eyeOf({ look, bearing, pitch, distance }: Shot): P3 {
  const flat = Math.sin(pitch) * distance;
  return [
    look[0] - Math.sin(bearing) * flat,
    look[1] + Math.cos(pitch) * distance,
    look[2] + Math.cos(bearing) * flat,
  ];
}
export function between(eye: P3, look: P3, lens: number, tilt: number): Shot {
  const [x, y, z] = look.map((v, i) => v - eye[i]!) as P3,
    distance = Math.hypot(x, y, z);
  return {
    look,
    bearing: Math.atan2(x, -z),
    pitch: Math.acos(Math.max(-1, Math.min(1, -y / distance))),
    distance,
    lens,
    tilt,
  };
}
/** The way from one angle to another by the shorter side. */
export const turnTo = (from: number, to: number, share: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;
/** Cameras behind the rider and at the rider's eyes, for one piece. */
export function buildView(piece: Piece, { surface }: LandMesh) {
  // Heights are worked out once: calm, and never inside the ground.
  const under = piece.along((t) => {
      const m = piece.at(t);
      return surface(m.x, m.z);
    }, 0.35),
    behind = piece.along((t) => {
      const m = piece.at(t);
      let top = -Infinity;
      // The highest ground around the place where the camera will be
      for (const back of [BACK - 1.5, BACK, BACK + 1.5])
        for (const side of [-1.5, 0, 1.5])
          top = Math.max(
            top,
            surface(
              m.x - m.cx * back + m.cz * side,
              m.z - m.cz * back - m.cx * side,
            ),
          );
      return Math.max(top + 1.7, surface(m.x, m.z) + 2.7);
    }, 0.7);
  /** Lifts a calm height where the ground comes too close. It begins early and
   * ends late: a sudden lift would shake the picture. */
  const above = (
    height: (t: number) => number,
    least: (t: number) => number,
  ) => {
    const SOFT_S = 0.2,
      reach = 3 * SOFT_S,
      miss = (t: number) => Math.max(0, least(t) - height(t)),
      more = piece.along((t) => {
        let most = 0;
        for (let k = -6; k <= 6; k++)
          most = Math.max(
            most,
            miss(Math.min(piece.to, Math.max(piece.from, t + (k * reach) / 6))),
          );
        return most;
      }, SOFT_S);
    return (t: number) => height(t) + more(t);
  };
  const ground = (t: number, back: number) => {
      const m = piece.at(t);
      return surface(m.x - m.cx * back, m.z - m.cz * back);
    },
    eyes = above(under, (t) => ground(t, 0.12) - 0.25),
    drone = above(behind, (t) => ground(t, BACK) + 1.3);
  return (t: number, camera: Camera, calm: boolean): Shot => {
    const m = piece.at(t),
      lean = calm ? 0 : Math.tanh(m.sway / 3);
    if (camera === "first") {
      const x = m.x - m.cx * 0.12,
        z = m.z - m.cz * 0.12;
      return between(
        [x, eyes(t) + 1.66 + m.lift, z],
        [m.x + m.cx * 12, under(t + 1.2) - 0.7, m.z + m.cz * 12],
        84,
        0.095 * lean,
      );
    }
    const x = m.x - m.cx * BACK,
      z = m.z - m.cz * BACK;
    return between(
      [x, drone(t) + m.lift * 0.3, z],
      [m.x + m.cx * 5, under(t + 0.45) + 1.15, m.z + m.cz * 5],
      58,
      0.05 * lean,
    );
  };
}
/** From one picture to another. Equal steps in scale, not in metres, look even.
 * The view moves over as fast as it closes in, so the rider stays in sight. */
export function blend(from: Shot, to: Shot, share: number): Shot {
  const mix = (a: number, b: number) => a + (b - a) * share,
    distance = from.distance * (to.distance / from.distance) ** share,
    way = from.distance - to.distance,
    near = Math.abs(way) < 1 ? share : (from.distance - distance) / way;
  return {
    look: from.look.map((v, i) => v + (to.look[i]! - v) * near) as P3,
    bearing: turnTo(from.bearing, to.bearing, share),
    pitch: mix(from.pitch, to.pitch),
    distance,
    lens: mix(from.lens, to.lens),
    tilt: mix(from.tilt, to.tilt),
  };
}
/** The whole run in one picture: from above, or tilted for calm 3D. */
export function wholeRun(
  points: readonly { x: number; z: number }[],
  surface: LandMesh["surface"],
  pitch: number,
  [width, height]: [number, number],
): Shot {
  const range = (key: "x" | "z") =>
      points.reduce(
        ([a, b], p) => [Math.min(a, p[key]), Math.max(b, p[key])],
        [Infinity, -Infinity],
      ),
    [west, east] = range("x"),
    [north, south] = range("z"),
    x = (west! + east!) / 2,
    z = (north! + south!) / 2,
    lens = 37,
    // Metres to a pixel with a margin of 50 pixels, never closer than 100 m
    scale = Math.max(
      (east! - west!) / Math.max(40, width - 100),
      (south! - north!) / Math.max(40, height - 100),
      100 / height,
    );
  return {
    look: [x, surface(x, z), z],
    bearing: 0,
    pitch,
    distance: (scale * height) / 2 / Math.tan((lens * Math.PI) / 360),
    lens,
    tilt: 0,
  };
}
