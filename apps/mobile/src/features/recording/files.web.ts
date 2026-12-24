import { recordingReader, type Recording } from "@snowmate/ride-recording";
import type { RecordingFile } from "./native";
/** The browser cannot record. The tests give it a generated recording, so that
 * everything after the sensors is checked with the real screens. */
export async function readRecording(
  { uri }: RecordingFile,
  onProgress: (share: number) => void,
  _isWanted: () => boolean,
): Promise<Recording | null> {
  const reader = recordingReader();
  reader.push(new Uint8Array(await (await fetch(uri)).arrayBuffer()));
  onProgress(1);
  return reader.finish();
}
export const exportRecording = async (_file: RecordingFile) => {};
export const loadText = async (_file: RecordingFile): Promise<string | null> =>
  null;
export async function saveText(_file: RecordingFile, _text: string) {}
