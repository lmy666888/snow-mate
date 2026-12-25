/** Opens the packed replay page on its own, for pictures and measurements. It gets
 * the same checked messages as from the app. Only the generated demo day is used. */
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "@playwright/test";
import type { RideDay } from "@snowmate/ride-track";
import {
  readFromPage,
  write,
  type FromPage,
  type ToPage,
} from "../apps/mobile/src/features/coach/replay/messages";
const root = new URL("..", import.meta.url);
export const demo = JSON.parse(
  readFileSync(
    new URL("apps/mobile/src/features/coach/day/demoDay.json", root),
    "utf8",
  ),
) as RideDay;
export const packed = () =>
  (
    JSON.parse(
      readFileSync(
        new URL("apps/mobile/src/generated/rideMap.json", root),
        "utf8",
      ),
    ) as { html: string }
  ).html;
export const open = () => chromium.launch({ channel: "chromium" });
export async function openPage(
  browser: Browser,
  load: ToPage,
  options: {
    width?: number;
    height?: number;
    ratio?: number;
    /** Runs before the page's own script. */
    script?: string;
  } = {},
) {
  const { width = 430, height = 760, ratio = 2 } = options,
    page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: ratio,
    }),
    heard: FromPage[] = [],
    waiting = new Set<() => void>();
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (m) => m.type() === "error" && console.error(m.text()));
  await page.exposeFunction("heard", (text: string) => {
    const message = readFromPage(text);
    if (!message) return;
    heard.push(message);
    waiting.forEach((f) => f());
  });
  // On its own the page speaks to itself. Its own words are not for it.
  await page.addInitScript(() =>
    window.addEventListener("message", (e) =>
      (window as unknown as { heard(t: string): void }).heard(e.data),
    ),
  );
  if (options.script) await page.addInitScript(options.script);
  await page.route("http://replay.test/", (r) =>
    r.fulfill({ contentType: "text/html", body: packed() }),
  );
  const until = <T extends FromPage["type"]>(type: T, from = 0) =>
    new Promise<Extract<FromPage, { type: T }>>((done, fail) => {
      const timer = setTimeout(
          () => fail(new Error(`no "${type}" from the page`)),
          60_000,
        ),
        look = () => {
          const found = heard.slice(from).find((m) => m.type === type);
          if (!found) return;
          clearTimeout(timer);
          waiting.delete(look);
          done(found as Extract<FromPage, { type: T }>);
        };
      waiting.add(look);
      look();
    });
  const say = (message: ToPage) =>
    page.evaluate((text) => window.postMessage(text, "*"), write(message));
  const began = Date.now();
  await page.goto("http://replay.test/");
  await until("ready");
  await say(load);
  await until("loaded");
  return {
    page: page as Page,
    say,
    until,
    heard,
    openedMs: Date.now() - began,
    async to3d() {
      const from = heard.length;
      await say({ type: "view", view: "3d" });
      await until("arrived", from);
    },
  };
}
