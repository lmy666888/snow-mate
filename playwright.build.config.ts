import { defineConfig } from "@playwright/test";
// The production web build downloads each page on first use; the development server does not.
// Run `pnpm build` first.
export default defineConfig({
  testDir: "./apps/mobile/tests/web-build",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: ".local/build-results",
  use: {
    channel: "chromium",
    baseURL: "http://127.0.0.1:8094",
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/serve-web.mjs apps/mobile/dist 8094",
    url: "http://127.0.0.1:8094",
    reuseExistingServer: false,
  },
});
