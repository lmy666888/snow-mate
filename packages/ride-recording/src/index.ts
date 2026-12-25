/** The file a phone writes on the mountain, and how to read it back.
 * Nothing here is sent anywhere. See README.md. */
export { analyseRecording } from "./analyse";
export {
  viewCurves,
  type CurveView,
  type Curves,
  type Point,
  type Step,
} from "./curves";
export { EXTENSION } from "./format";
export type { Span, Stream } from "./health";
export { recordingReader, type Recording, type RecordingEvent } from "./read";
export {
  SUMMARY_VERSION,
  summarise,
  type Summary,
  type TracePoint,
} from "./summary";
