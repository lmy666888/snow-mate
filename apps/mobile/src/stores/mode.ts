import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { backend } from "../backend/client";
import { safeStorage } from "../services/storage";
export type Mode = "demo" | "account";
interface ModeState {
  mode: Mode;
  setMode: (mode: Mode) => void;
}
/** Only a button press changes the mode. Network and sign-in errors never do. */
export const useMode = create<ModeState>()(
  persist(
    (set) => ({
      mode: "demo",
      setMode: (mode) => set({ mode }),
    }),
    {
      name: "snowmate:mode:v1",
      storage: createJSONStorage(() => safeStorage),
      skipHydration: true,
      partialize: (s) => ({ mode: s.mode }),
      merge: (stored, current) => ({
        ...current,
        mode:
          (stored as { mode?: unknown } | undefined)?.mode === "account"
            ? "account"
            : "demo",
      }),
    },
  ),
);
/**
 * Kept apart from the mode: any write to a persisted store saves it, and the session can arrive
 * before the saved mode is read, which would replace "account" with the default.
 * undefined: still reading the stored session. null: signed out.
 */
export const useSession = create<{ userId: string | null | undefined }>()(
  () => ({ userId: backend ? undefined : null }),
);
backend?.auth.onAuthStateChange((_event, session) =>
  useSession.setState({ userId: session?.user.id ?? null }),
);
