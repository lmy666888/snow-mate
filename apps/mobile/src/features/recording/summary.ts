import { useEffect, useState } from "react";
import {
  SUMMARY_VERSION,
  summarise,
  type Summary,
} from "@snowmate/ride-recording";
import { loadText, readRecording, saveText } from "./files";
import { recorder, type RecordingFile } from "./native";
/** The one last opened, so that the replay does not start from the beginning. */
let last: { id: string; bytes: number; summary: Summary } | null = null;
export const forget = () => {
  last = null;
};
export type Loading =
  | { state: "reading"; progress: number }
  | { state: "working" }
  | { state: "broken" }
  | { state: "missing" }
  | { state: "done"; file: RecordingFile; summary: Summary };
async function load(
  id: string,
  show: (l: Loading) => void,
  isWanted: () => boolean,
): Promise<void> {
  const file = (await recorder!.list()).find((f) => f.id === id);
  if (!file) return show({ state: "missing" });
  if (last?.id !== id || last.bytes !== file.bytes) {
    const saved = await savedSummary(file);
    if (saved) last = { id, bytes: file.bytes, summary: saved };
    else {
      const recording = await readRecording(
        file,
        (progress) => isWanted() && show({ state: "reading", progress }),
        isWanted,
      );
      if (!isWanted()) return;
      if (!recording) return show({ state: "broken" });
      show({ state: "working" });
      // Draws the words first: the calculation blocks the screen for a moment.
      await new Promise((next) => setTimeout(next, 50));
      const summary = summarise(recording);
      last = { id, bytes: file.bytes, summary };
      // Without the saved result the next visit only takes longer.
      await saveText(
        file,
        JSON.stringify({ bytes: file.bytes, summary }),
      ).catch(() => {});
    }
  }
  if (isWanted()) show({ state: "done", file, summary: last!.summary });
}
async function savedSummary(file: RecordingFile): Promise<Summary | null> {
  try {
    const saved = JSON.parse((await loadText(file)) ?? "null") as {
      bytes: number;
      summary: Summary;
    } | null;
    // A recording that went on afterwards has another size.
    return saved?.bytes === file.bytes &&
      saved.summary.version === SUMMARY_VERSION
      ? saved.summary
      : null;
  } catch {
    return null;
  }
}
export function useSummary(id: string | undefined): Loading {
  const [loading, setLoading] = useState<Loading>({
    state: "reading",
    progress: 0,
  });
  useEffect(() => {
    let wanted = true;
    const show = (l: Loading) => wanted && setLoading(l);
    if (!id || !recorder) show({ state: "missing" });
    else load(id, show, () => wanted).catch(() => show({ state: "broken" }));
    return () => {
      wanted = false;
    };
  }, [id]);
  return loading;
}
