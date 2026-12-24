import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { recorder, type PhoneCheck, type RecorderStatus } from "./native";
/** Runs while the screen is visible and never in the pocket: the recorder works
 * without JavaScript, and a busy screen in the background only costs battery. */
export function useWhileActive(work: () => void, everyMs?: number) {
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const set = (active: boolean) => {
      clearInterval(timer);
      if (!active) return;
      work();
      if (everyMs) timer = setInterval(work, everyMs);
    };
    set(AppState.currentState === "active");
    const listener = AppState.addEventListener("change", (s) =>
      set(s === "active"),
    );
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [work, everyMs]);
}
export function useRecorder() {
  const [status, setStatus] = useState<RecorderStatus | null>(null),
    [check, setCheck] = useState<PhoneCheck | null>(null);
  const refresh = useCallback(() => {
      void recorder?.status().then(setStatus, () => {});
    }, []),
    look = useCallback(() => {
      void recorder?.check().then(setCheck, () => {});
    }, []);
  useWhileActive(refresh, 1000);
  // Settings may have changed while the app was away.
  useWhileActive(look);
  return { status, check, setCheck, refresh };
}
