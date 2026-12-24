import Constants from "expo-constants";
import { Platform } from "react-native";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isLocalAddress, reachableAddress } from "./address";
import { tokenStorage } from "./tokenStorage";
const configured = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? "";
const url =
  Platform.OS === "web"
    ? configured
    : reachableAddress(configured, Constants.expoConfig?.hostUri);
/** Null when no local server is configured. There is no fallback to demo data. */
export const backend: SupabaseClient | null =
  key && isLocalAddress(url)
    ? createClient(url, key, {
        // The library waits 7 s before it reports a lost server. The queries try again themselves.
        db: { retry: false },
        auth: {
          storage: tokenStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : null;
export function requireBackend(): SupabaseClient {
  if (!backend) throw new Error("No local server configured");
  return backend;
}
