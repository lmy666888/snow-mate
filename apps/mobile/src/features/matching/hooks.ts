import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { backend } from "../../backend/client";
import { useSession } from "../../stores/mode";
import { loadAccount, loadMatches } from "./api";
import { isOffline } from "./model";
// "always": a request without a network must fail visibly instead of waiting in silence.
export const live = {
  networkMode: "always",
  staleTime: 0,
  // One quick second try for a short break. A refusal is shown at once.
  retry: (failures: number, error: unknown) => failures < 1 && isOffline(error),
  retryDelay: 700,
} as const;
export const useUserId = () => useSession((s) => s.userId) ?? "";
export function useAccount() {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["account", userId],
    queryFn: () => loadAccount(userId),
    enabled: !!userId,
  });
}
export function useMatches() {
  const userId = useUserId();
  return useQuery({
    ...live,
    queryKey: ["matches", userId],
    queryFn: loadMatches,
    enabled: !!userId,
    // A block is silent for the other rider, so the list also refreshes by itself.
    refetchInterval: 15_000,
  });
}
/** New matches and messages arrive over Realtime; row level security filters them. */
export function useLiveUpdates() {
  const userId = useUserId(),
    client = useQueryClient();
  useEffect(() => {
    if (!backend || !userId) return;
    const db = backend;
    const channel = db
      .channel(`rider-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => {
          void client.invalidateQueries({ queryKey: ["matches"] });
          void client.invalidateQueries({ queryKey: ["messages"] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches" },
        () => void client.invalidateQueries({ queryKey: ["matches"] }),
      )
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  }, [client, userId]);
}
