import { defineConfig } from "@playwright/test";
// The server reads PORT too, so a second one can run beside `pnpm lab`.
const server = `http://127.0.0.1:${process.env.PORT ?? 4174}`;
export default defineConfig({
  testDir: "./tests/ui",
  workers: 1,
  timeout: 30000,
  use: {
    channel: "chromium",
    baseURL: server,
    viewport: { width: 1600, height: 900 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node server.mjs",
    url: `${server}/lab/hardware`,
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
