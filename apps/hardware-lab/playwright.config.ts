import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/ui",
  workers: 1,
  timeout: 30000,
  use: {
    channel: "chromium",
    baseURL: "http://127.0.0.1:4174",
    viewport: { width: 1600, height: 900 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node server.mjs",
    url: "http://127.0.0.1:4174/lab/hardware",
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
