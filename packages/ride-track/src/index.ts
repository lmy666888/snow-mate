/** Turns phone GPS, pressure and motion into the runs of a day. Pure
 * calculation: nothing is stored or sent. See README.md for its limits. */
export * from "./types";
export { analyseDay } from "./analyse";
export { compactDay } from "./compact";
export { motionReducer } from "./motion";
export { demoScorer } from "./score";
export { altitudeOf, localMap } from "./geo";
export {
  drawn,
  HIDDEN_RADIUS_M,
  mapForPicture,
  type MapPicture,
  type Shape,
} from "./privacy";
export { fuseAltitude, TRUST, type Altitude } from "./altitude";
export { lookFor, sunAt, type Look } from "./daylight";
export {
  buildLand,
  gridElevation,
  landTracks,
  MEASURED_M,
  PISTE_M,
  type AreaKind,
  type Areas,
  type Elevation,
  type Land,
  type LandPoint,
  type LandTrack,
} from "./land/land";
export { nearLines, type XZ } from "./land/lines";
export { meshOf, type LandMesh } from "./land/mesh";
export { hash, noise, random, step } from "./land/noise";
export { CLEAR_M, plantTrees, type Tree } from "./land/trees";
