// Frame times of the community animations in headless Chromium, on the production web build.
// A desktop browser is not a phone: this finds regressions and says nothing about iOS or Android.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { chromium, type Page } from "@playwright/test";
import {
  admin,
  button,
  createMember,
  removeTestRiders,
} from "../apps/mobile/tests/social/helpers";
const root = "apps/mobile/dist",
  port = 8090,
  shots = process.env.SHOTS;
const types: Record<string, string> = {
  js: "text/javascript",
  html: "text/html",
  ttf: "font/ttf",
  jpg: "image/jpeg",
};
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url!, "http://x").pathname);
  const file = await readFile(join(root, path)).catch(() => null),
    name = file ? path : "/index.html";
  res.setHeader(
    "Content-Type",
    types[name.split(".").at(-1)!] ?? "application/octet-stream",
  );
  res.end(file ?? (await readFile(join(root, "index.html"))));
}).listen(port, "127.0.0.1");
/** Every frame time while the action runs, for at least the given time. */
async function measure(page: Page, ms: number, act: () => Promise<unknown>) {
  await page.evaluate((length) => {
    const times: number[] = [],
      start = performance.now();
    let last = start;
    (window as never as { frames: Promise<number[]> }).frames = new Promise(
      (resolve) => {
        const step = (now: number) => {
          times.push(now - last);
          last = now;
          if (now - start < length) requestAnimationFrame(step);
          else resolve(times.slice(1));
        };
        requestAnimationFrame(step);
      },
    );
  }, ms);
  await act();
  const times = (
    await page.evaluate(
      () => (window as never as { frames: Promise<number[]> }).frames,
    )
  ).sort((x, y) => x - y);
  const at = (q: number) => times[Math.floor((times.length - 1) * q)];
  return {
    fps: (1000 * times.length) / times.reduce((x, y) => x + y, 0),
    p95: at(0.95),
    max: at(1),
    late: (100 * times.filter((x) => x > 25).length) / times.length,
  };
}
async function main() {
  await removeTestRiders();
  const db = admin(),
    ada = await createMember("Ada"),
    bo = await createMember("Bo");
  const browser = await chromium.launch({ channel: "chromium" });
  const page = await (
    await browser.newContext({
      baseURL: `http://127.0.0.1:${port}`,
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
    })
  ).newPage();
  // tsx wraps named functions with a helper that the page does not have.
  await page.addInitScript("globalThis.__name = (f) => f");
  try {
    // Forty published posts, every second one with a drawn picture.
    const bytes = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 800;
      const g = canvas.getContext("2d")!;
      const sky = g.createLinearGradient(0, 0, 0, 800);
      sky.addColorStop(0, "#9fbfe0");
      sky.addColorStop(1, "#f3dfe8");
      g.fillStyle = sky;
      g.fillRect(0, 0, 1200, 800);
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(0, 800);
      g.lineTo(460, 210);
      g.lineTo(760, 520);
      g.lineTo(950, 330);
      g.lineTo(1200, 800);
      g.fill();
      return canvas.toDataURL("image/jpeg", 0.85);
    });
    const path = `${ada.id}/drawn.jpg`;
    const upload = await db.storage
      .from("post-media")
      .upload(path, Buffer.from(bytes.split(",")[1], "base64"), {
        contentType: "image/jpeg",
      });
    if (upload.error) throw upload.error;
    const { data: posts, error } = await db
      .from("posts")
      .insert(
        Array.from({ length: 40 }, (_, i) => ({
          author_id: ada.id,
          body: `Lap ${i + 1}: soft snow, long turns.`,
          circle: "carving",
          tags: ["carving"],
          state: "published",
          published_at: new Date(Date.now() - i * 60_000).toISOString(),
          ride_card:
            i % 4 === 1
              ? {
                  source: "simulated",
                  runs: 8,
                  minutes: 142,
                  vertical_m: 2140,
                  top_speed_kmh: 46,
                }
              : null,
        })),
      )
      .select("id");
    if (error) throw error;
    const first = await db.from("post_media").insert({
      post_id: posts[0].id,
      position: 0,
      alt: "A drawn slope",
      upload_path: `${ada.id}/${posts[0].id}/0.jpg`,
      clean_path: path,
      width: 1200,
      height: 800,
    });
    if (first.error) throw first.error;
    await page.goto("/account/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(bo.email);
    await page.getByLabel("Password", { exact: true }).fill(bo.password);
    await button(page, "Sign in").click();
    await page.getByRole("tab", { name: "Community" }).click();
    await button(page, "Newest").click();
    const picture = page.getByRole("button", { name: /Open picture/ }).first();
    await picture.waitFor();
    await page.waitForTimeout(800);
    const cdp = await page.context().newCDPSession(page);
    const rows: string[] = [];
    for (const slower of [1, 4]) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: slower });
      const list = page.getByTestId("post-list");
      const runs: [string, number, () => Promise<unknown>][] = [
        [
          "List entering",
          900,
          async () => {
            await button(page, "Suggested").click();
            await button(page, "Newest").click();
          },
        ],
        [
          "Snow while refreshing",
          900,
          () => button(page, "Refresh posts").first().click(),
        ],
        ["Picture opening", 500, () => picture.click()],
        ["Picture closing", 500, () => button(page, "Close picture").click()],
        [
          "Like",
          700,
          async () => {
            const like = page
              .getByRole("button", { name: /^(Like|Unlike) post$/ })
              .first();
            await like.click();
          },
        ],
        [
          "Scrolling the list",
          2000,
          async () => {
            const box = (await list.boundingBox())!;
            await page.mouse.move(box.x + 100, box.y + 300);
            for (let i = 0; i < 25; i++) {
              await page.mouse.wheel(0, 120);
              await page.waitForTimeout(30);
            }
          },
        ],
      ];
      for (const [name, ms, act] of runs) {
        const m = await measure(page, ms, act);
        if (shots && slower === 1)
          await page.screenshot({
            path: `${shots}/${name.replaceAll(" ", "-")}.png`,
          });
        rows.push(
          `| ${name} | ${slower}x | ${m.fps.toFixed(1)} | ${m.p95.toFixed(1)} | ${m.max.toFixed(1)} | ${m.late.toFixed(1)}% |`,
        );
        await page.waitForTimeout(500);
      }
      await list.evaluate((el) => el.scrollTo(0, 0));
      if (await button(page, "Unlike post").first().isVisible())
        await button(page, "Unlike post").first().click();
      await page.waitForTimeout(400);
    }
    console.log(
      "| Animation | CPU slowdown | Mean fps | p95 frame ms | Longest ms | Frames over 25 ms |\n|---|---|---|---|---|---|",
    );
    console.log(rows.join("\n"));
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    if (shots)
      for (const [name, url] of [
        ["compose", "/community/create"],
        ["guidelines", "/community/guidelines"],
        ["data", "/account/data"],
        ["post", `/community/post?id=${posts[1].id}`],
      ]) {
        await page.goto(url);
        await page.waitForTimeout(1500);
        await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
      }
  } finally {
    await browser.close();
    await db.storage.from("post-media").remove([`${ada.id}/drawn.jpg`]);
    await removeTestRiders();
    server.close();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
