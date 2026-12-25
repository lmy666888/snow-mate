import { File } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { recordingReader, type Recording } from "@snowmate/ride-recording";
import type { RecordingFile } from "./native";
/** Small enough that the screen answers between two pieces. */
const PIECE = 1 << 17;
/** Null when nothing in the file can be read. */
export async function readRecording(
  { uri, bytes }: RecordingFile,
  onProgress: (share: number) => void,
  isWanted: () => boolean,
): Promise<Recording | null> {
  const handle = new File(uri).open(),
    reader = recordingReader();
  try {
    for (let done = 0; isWanted();) {
      const piece = await handle.readBytes(PIECE);
      if (!piece.length) break;
      reader.push(piece);
      done += piece.length;
      onProgress(Math.min(1, done / (bytes || 1)));
      // Lets touches and drawing go first.
      await new Promise((next) => setTimeout(next));
    }
  } finally {
    handle.close();
  }
  return isWanted() ? reader.finish() : null;
}
/** Opens the share sheet. This is the only way a recording leaves the phone. */
export const exportRecording = (file: RecordingFile) =>
  Sharing.shareAsync(file.uri, {
    mimeType: "application/octet-stream",
    UTI: "public.data",
  });
/** Removed together with the recording, see RideRecorderModule.swift. */
const beside = ({ uri }: RecordingFile) =>
  new File(uri.replace(/\.snowride$/, ".day.json"));
export const loadText = async (file: RecordingFile) =>
  beside(file).exists ? beside(file).text() : null;
export async function saveText(file: RecordingFile, text: string) {
  beside(file).write(text);
}
