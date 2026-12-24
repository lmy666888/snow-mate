import { defineConfig } from "@playwright/test";
// Two real accounts against the local Supabase. Run `pnpm backend:start` first.
export default defineConfig({
  testDir: "./apps/mobile/tests/social",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: ".local/social-results",
  use: {
    channel: "chromium",
    baseURL: "http://127.0.0.1:8082",
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command:
        "pnpm --filter @snowmate/mobile exec expo start --web --port 8082",
      url: "http://127.0.0.1:8082",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "pnpm moderation:console",
      url: "http://127.0.0.1:4175",
      reuseExistingServer: !process.env.CI,
    },
  ],
});
