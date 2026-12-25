/** Opens the built pages for pictures and measurements. */
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import type { Camera, Look } from "./src/types";
export const open = () => chromium.launch({ channel: "chromium" });
export async function openPage(
  browser: Browser,
  name: "index" | "maplibre",
  ratio = 2,
  height = 760,
) {
  const page = await browser.newPage({
    viewport: { width: 430, height },
    deviceScaleFactor: ratio,
  });
  page.on("pageerror", (e) => console.error(`${name}: ${e.message}`));
  page.on(
    "console",
    (m) => m.type() === "error" && console.error(`${name}: ${m.text()}`),
  );
  const start = Date.now();
  await page.goto(
    `file://${fileURLToPath(new URL(`dist/${name}.html`, import.meta.url))}`,
  );
  await page.waitForSelector("body[data-state=ready]", { timeout: 60_000 });
  return { page, openedMs: Date.now() - start };
}
interface Hook {
  set(options: { look?: Look; camera?: Camera; at?: number }): void;
  draw(t: number): void;
  size(): { triangles: number; calls: number };
}
export type WithSample = Window & typeof globalThis & { sample: Hook };
export async function show(
  page: Page,
  look: Look,
  camera: Camera,
  at: number,
  wait: number,
) {
  await page.evaluate((o) => (window as WithSample).sample.set(o), {
    look,
    camera,
    at,
  });
  await page.waitForTimeout(wait);
}
