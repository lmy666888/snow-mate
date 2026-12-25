/** `pnpm ride-world:pictures` draws the review pictures, `--film` the three clips
 * as video into .local. Everything in them is demo data. */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { demoDay } from "../../apps/mobile/src/features/coach/day/model";
import { write } from "../../apps/mobile/src/features/coach/replay/messages";
import { loadMessage } from "../../apps/mobile/src/features/coach/replay/model";
import { buildSample } from "./build";
import { open, openPage, show, type WithSample } from "./browser";
import { CLIP } from "./src/data";
import type { Look } from "./src/types";
const LOOKS: [Look, string][] = [
    ["sunset", "日落"],
    ["dawn", "清晨"],
    ["night", "夜滑"],
  ],
  root = new URL("../../", import.meta.url),
  folder = new URL("docs/design/review/m1.1/", root),
  AT = 4.6;
await buildSample();
const browser = await open();
const bare = (page: Page) =>
  page.evaluate(() => (document.body.dataset.bare = ""));
const jpeg = async (page: Page) =>
  `data:image/jpeg;base64,${(await page.screenshot({ type: "jpeg", quality: 90 })).toString("base64")}`;
/** Puts pictures with captions side by side. */
async function sheet(name: string, cells: [string, string][], columns: number) {
  const page = await browser.newPage({
    viewport: { width: columns * 376 + 16, height: 400 },
  });
  await page.setContent(`<style>body{margin:0;padding:16px 8px 8px;background:#1b1433;color:#fff;font:600 17px system-ui,"PingFang SC";display:grid;grid-template-columns:repeat(${columns},1fr);width:max-content}
figure{margin:0 8px 12px}img{width:360px;display:block;border-radius:14px}figcaption{padding:0 2px 8px}</style>${cells.map(([t, src]) => `<figure><figcaption>${t}</figcaption><img src="${src}"></figure>`).join("")}`);
  await page.screenshot({
    path: fileURLToPath(new URL(`ride-world-${name}.png`, folder)),
    fullPage: true,
  });
  await page.close();
}
/** The replay that is in the App today, at the same moment of the same run. */
async function today() {
  const page = await browser.newPage({
      viewport: { width: 430, height: 760 },
      deviceScaleFactor: 2,
    }),
    { html } = JSON.parse(
      readFileSync(
        new URL("apps/mobile/src/generated/rideMap.json", root),
        "utf8",
      ),
    ) as { html: string };
  // Opened by itself, the page takes its own window for the app around it.
  await page.addInitScript(() => {
    const heard: string[] = [];
    addEventListener("message", ({ data }) =>
      heard.push(JSON.parse(data).type),
    );
    Object.assign(window, { heard });
  });
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("http://app.test/");
  const heard = (type: string) =>
      page.waitForFunction(
        (t) => (window as unknown as { heard: string[] }).heard.includes(t),
        type,
      ),
    send = (text: string) =>
      page.evaluate((t) => window.postMessage(t, "*"), text);
  await heard("ready");
  await send(write(loadMessage(demoDay, CLIP.run, false)));
  await heard("loaded");
  await send(write({ type: "seek", seconds: CLIP.from + AT }));
  await send(write({ type: "view", view: "3d" }));
  await heard("arrived");
  await page.waitForTimeout(1500);
  const picture = await jpeg(page);
  await page.close();
  return picture;
}
if (process.argv.includes("--film")) {
  const out = new URL(".local/ride-world/", root);
  mkdirSync(out, { recursive: true });
  await Promise.all(
    LOOKS.map(async ([look]) => {
      const { page } = await openPage(browser, "index");
      await bare(page);
      await page.evaluate(() => {
        const mark = document.createElement("div");
        mark.textContent = "SIMULATED · 演示滑行，虚构的雪山";
        mark.style.cssText =
          "position:fixed;left:0;right:0;bottom:14px;text-align:center;font:600 13px system-ui;text-shadow:0 1px 4px #000";
        document.body.append(mark);
      });
      const film = spawn(
        "ffmpeg",
        [
          "-v",
          "error",
          "-y",
          "-f",
          "image2pipe",
          "-framerate",
          "30",
          "-c:v",
          "mjpeg",
          "-i",
          "-",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-crf",
          "19",
          "-movflags",
          "+faststart",
          fileURLToPath(new URL(`${look}.mp4`, out)),
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      );
      for (let i = 0; i < CLIP.seconds * 30; i++) {
        // The last five seconds through the rider's eyes
        await show(page, look, i < 300 ? "third" : "first", i / 30, 0);
        film.stdin.write(await page.screenshot({ type: "jpeg", quality: 92 }));
      }
      film.stdin.end();
      await new Promise((done) => film.on("close", done));
    }),
  );
} else {
  mkdirSync(folder, { recursive: true });
  const [now, three, map] = await Promise.all([
    today(),
    openPage(browser, "index").then(async ({ page }) => {
      await bare(page);
      const take = async (
        look: Look,
        camera: "third" | "first" | "app",
        at = AT,
      ) => {
        await show(page, look, camera, at, 150);
        return jpeg(page);
      };
      const third: string[] = [],
        first: string[] = [],
        app: string[] = [];
      for (const [look] of LOOKS) {
        third.push(await take(look, "third"));
        first.push(await take(look, "first", 5.5));
        app.push(await take(look, "app"));
      }
      return { third, first, app };
    }),
    openPage(browser, "maplibre").then(async ({ page }) => {
      await bare(page);
      const third: string[] = [];
      for (const [look] of LOOKS) {
        await show(page, look, "third", AT, 1500);
        third.push(await jpeg(page));
      }
      return { third };
    }),
  ]);
  await Promise.all([
    ...LOOKS.flatMap(([look, label], i) => [
      sheet(
        `${i + 1}-${look}`,
        [
          [`${label} · 跟随（第三人称）`, three.third[i]!],
          [`${label} · 第一人称`, three.first[i]!],
        ],
        2,
      ),
    ]),
    sheet(
      "4-before-after",
      [
        ["改动前", now],
        ...LOOKS.map(
          ([, l], i) => [`改动后 · ${l}`, three.app[i]!] as [string, string],
        ),
      ],
      4,
    ),
    sheet(
      "5-engines",
      [
        ...LOOKS.map(
          ([, l], i) => [`MapLibre · ${l}`, map.third[i]!] as [string, string],
        ),
        ...LOOKS.map(
          ([, l], i) =>
            [`Three.js · ${l}`, three.third[i]!] as [string, string],
        ),
      ],
      3,
    ),
  ]);
}
await browser.close();
