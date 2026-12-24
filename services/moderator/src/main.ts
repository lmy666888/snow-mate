import { localServer } from "./local.ts";
import { runChecks, runCleanup, runDeletions, runPurge } from "./service.ts";
const db = localServer();
let running = true;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    running = false;
  });
console.log("Moderation service: local rules only, local Supabase only.");
while (running) {
  let work = 0;
  for (const step of [runChecks, runCleanup, runDeletions, runPurge])
    try {
      work += await step(db);
    } catch (error) {
      console.error(`${step.name}: ${(error as Error).message}`);
    }
  if (!work) await new Promise((resolve) => setTimeout(resolve, 1000));
}
