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
