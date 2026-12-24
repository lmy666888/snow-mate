import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
/** Server rights on the local stack only. The key is read at start and never written anywhere. */
export function localServer(): SupabaseClient {
  const out = execFileSync(
    "pnpm",
    ["-s", "exec", "supabase", "status", "-o", "json"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      cwd: new URL("../../..", import.meta.url),
    },
  );
  const status = JSON.parse(
    out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1),
  ) as { API_URL: string; SECRET_KEY: string };
  if (!["127.0.0.1", "localhost"].includes(new URL(status.API_URL).hostname))
    throw new Error(
      "The moderation service only runs against a local Supabase",
    );
  return createClient(status.API_URL, status.SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
