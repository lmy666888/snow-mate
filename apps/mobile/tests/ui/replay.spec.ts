import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
const review = path.resolve(
  process.env.SNOWMATE_REVIEW_DIR ?? ".local/review/m1.4",
);
fs.mkdirSync(review, { recursive: true });
let problems: string[] = [],
  outside: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  outside = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:8081|data:|blob:|about:)/.test(r.url()))
      outside.push(r.url());
  });
});
test.afterEach(() => {
  expect(problems).toEqual([]);
  // The mountain, the map library and the track all come with the app.
  expect(outside).toEqual([]);
});
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const replay = (page: Page) => page.getByTestId("replay");
const arrived = (page: Page) =>
  expect(replay(page)).not.toHaveAttribute("aria-busy", "true", {
    timeout: 60_000,
  });
const frameOf = (page: Page) =>
  page.frames().find((f) => f !== page.mainFrame())!;
/** How much of the picture has the dark colour of run 6. */
async function trackPixels(page: Page) {
  const png = (await replay(page).screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data: p } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    for (let i = 0; i < p.length; i += 4)
      if (
        Math.abs(p[i]! - 0x5a) +
          Math.abs(p[i + 1]! - 0x35) +
          Math.abs(p[i + 2]! - 0x52) <
        30
      )
        count++;
    return count;
  }, png);
}
async function time(page: Page) {
  const [m, s] = (await page.getByTestId("replay-time").textContent())!
    .split(" / ")[0]!
    .split(":")
    .map(Number);
  return m! * 60 + s!;
}
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(review, `${name}.png`) });
}

test.describe("with motion", () => {
  test.use({
    reducedMotion: "no-preference",
    viewport: { width: 393, height: 1000 },
  });
  test("overview, tap a run, fly into 3D, play, first person, back", async ({
    page,
  }) => {
    // Machines without a graphics card draw this slowly.
    test.setTimeout(300_000);
    await page.goto("/coach");
    const map = page.getByTestId("ride-map"),
      box = (await map.boundingBox())!;
    await map.click({
      position: { x: box.width * 0.71, y: box.height * 0.22 },
    });
    await button(page, "Fly in: replay in 3D").click();
    await expect(page.getByText("Run 6", { exact: true })).toBeVisible();
    await expect(page.getByText("Building the mountain…")).toHaveCount(0, {
      timeout: 60_000,
    });
    await page.waitForTimeout(700);
    // On the way from above. The view is not settled yet.
    await expect(replay(page)).toHaveAttribute("aria-busy", "true");
    // Every part of the flight shows the mountain, never an empty picture.
    for (let i = 0; i < 4; i++) {
      expect(await trackPixels(page)).toBeGreaterThan(100);
      if (i === 1) await shot(page, "m1.4-06-fly-in");
      await page.waitForTimeout(400);
    }
    await arrived(page);
    await expect(replay(page).getByText("SIMULATED")).toBeVisible();
    const still = await replay(page).screenshot();
    await button(page, "Play").click();
    await expect.poll(() => time(page), { timeout: 90_000 }).toBeGreaterThan(3);
    await shot(page, "m1.4-07-3d");
    await button(page, "Pause").click();
    await expect(button(page, "Play")).toBeVisible();
    const paused = await time(page);
    expect((await replay(page).screenshot()).equals(still)).toBe(false);
    await page.waitForTimeout(1200);
    expect(await time(page)).toBe(paused);
    // Drag to the middle of the run.
    const bar = (await page.getByTestId("scrubber").boundingBox())!,
      y = bar.y + bar.height / 2;
    await page.mouse.move(bar.x + 4, y);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width * 0.3, y, { steps: 4 });
    await page.mouse.move(bar.x + bar.width * 0.5, y, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.abs((await time(page)) - 171))
      .toBeLessThan(6);
    await expect(page.getByTestId("hud")).toHaveCount(0);
    await button(page, "Rider's eyes").click();
    const hud = page.getByTestId("hud");
    await expect(hud).toContainText("SIMULATED HUD · REPLAY ONLY");
    await expect(hud).toContainText("DEMO SCORE");
    await expect(hud).toContainText(/Edge (≈ \d+° \(estimate\)|–)/);
    // Eight times faster really is faster.
    await button(page, "8×").click();
    const from = await time(page);
    await button(page, "Play").click();
    await expect
      .poll(() => time(page), { timeout: 90_000 })
      .toBeGreaterThan(from + 16);
    await button(page, "1×").click();
    await page.waitForTimeout(600);
    await shot(page, "m1.4-08-first-person");
    await button(page, "Pause").click();
    await expect(page.getByText(/Do not look at a HUD/)).toBeVisible();
    await button(page, "2D").click();
    await arrived(page);
    await expect(hud).toHaveCount(0);
    // From above the rider is on the map and inside the picture.
    const dot = (await frameOf(page).locator(".rider").boundingBox())!,
      picture = (await replay(page).boundingBox())!;
    expect(dot.x).toBeGreaterThan(picture.x);
    expect(dot.x + dot.width).toBeLessThan(picture.x + picture.width);
    expect(dot.y).toBeGreaterThan(picture.y);
    expect(dot.y + dot.height).toBeLessThan(picture.y + picture.height);
    await shot(page, "m1.4-09-2d");
    await button(page, "Go back").click();
    await expect(
      page.getByTestId("run-detail").getByText("Run 6 ★"),
    ).toBeVisible();
  });
});

test("reduced motion: no flight, and lost signal is skipped, not invented", async ({
  page,
}) => {
  await page.goto("/coach/replay?run=7");
  await arrived(page);
  await expect(page.getByText(/Less motion is on/)).toBeVisible();
  await button(page, "8×").click();
  await button(page, "Play").click();
  await expect(page.getByText(/Skipped \d+ s without a signal/)).toBeVisible({
    timeout: 60_000,
  });
  await button(page, "Pause").click();
});

test("a slow device leaves out pictures but keeps the time", async ({
  page,
}) => {
  // Two pictures a second inside the map page
  await page.addInitScript(() => {
    if (window.parent === window) return;
    const next = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => window.setTimeout(() => next(f), 500);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await page.goto("/coach/replay?run=6");
  await arrived(page);
  await button(page, "Play").click();
  await expect.poll(() => time(page)).toBeGreaterThan(0);
  const from = await time(page),
    began = Date.now();
  await page.waitForTimeout(15_000);
  const shown = (await time(page)) - from,
    real = (Date.now() - began) / 1000;
  // Up to one slow picture and one second of rounding at each end
  expect(Math.abs(shown - real)).toBeLessThan(real * 0.4);
  await button(page, "Pause").click();
});

test("without WebGL the flat map is shown", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return /webgl/.test(kind)
        ? null
        : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof get;
  });
  await page.goto("/coach/replay?run=6");
  await expect(page.getByText(/WebGL is missing/)).toBeVisible();
  await expect(page.getByTestId("ride-map")).toBeVisible();
  await expect(button(page, "Try 3D again")).toBeVisible();
  await shot(page, "m1.4-10-no-webgl");
});

test("the map page is sealed off and drops foreign messages", async ({
  page,
}) => {
  await page.goto("/coach/replay?run=6");
  await arrived(page);
  const frame = frameOf(page);
  const inside = await frame.evaluate(async () => {
    const blocked = async (f: () => unknown) => {
      try {
        await f();
        return false;
      } catch {
        return true;
      }
    };
    return {
      origin: self.origin,
      app: await blocked(() => window.parent.document.title),
      storage: await blocked(() => window.localStorage),
      network: await blocked(() => fetch("https://example.test/")),
      popup: window.open("https://example.test/") === null,
    };
  });
  expect(inside).toEqual({
    origin: "null",
    app: true,
    storage: true,
    network: true,
    popup: true,
  });
  // The browser reports the refusals above as errors.
  await expect.poll(() => problems.length).toBe(3);
  const refused = [...problems];
  expect(
    refused.every((p) => /Content Security Policy|sandboxed frame/.test(p)),
  ).toBe(true);
  // Broken messages to the page, and messages to the app from elsewhere
  await page.evaluate(() => {
    const target = document.querySelector("iframe")!.contentWindow!;
    for (const m of [
      "x",
      { v: 1, type: "seek", seconds: 100 },
      '{"v":1,"type":"seek","seconds":"100"}',
      '{"v":9,"type":"seek","seconds":100}',
    ])
      target.postMessage(m, "*");
    window.postMessage('{"v":1,"type":"tick","seconds":99,"playing":false}');
    window.postMessage('{"v":1,"type":"failed","reason":"error"}');
  });
  await page.waitForTimeout(500);
  expect(await time(page)).toBeLessThan(3);
  await expect(page.getByTestId("replay-fallback")).toHaveCount(0);
  // A page that goes somewhere else is taken away.
  await frame
    .evaluate(() => void (location.href = "about:blank"))
    .catch(() => {});
  await expect(page.getByTestId("replay-fallback")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  // Leaving a frame makes the browser report its old messages once more.
  problems = problems.filter((p) => !refused.includes(p));
});

test("Chinese, small screen: the HUD fits", async ({ page }) => {
  await page.goto("/profile/settings");
  await button(page, "简体中文").click();
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/coach/replay?run=4");
  await arrived(page);
  await button(page, "第一人称").click();
  await button(page, "前进 10 秒").click();
  const hud = page.getByTestId("hud");
  await expect(hud).toContainText("模拟 HUD · 仅用于回放");
  await expect(hud).not.toContainText(/turn|Edge|quality/);
  const picture = (await replay(page).boundingBox())!;
  for (const part of ["hud-speed", "hud-quality"]) {
    const box = (await page.getByTestId(part).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(picture.x);
    expect(box.x + box.width).toBeLessThanOrEqual(picture.x + picture.width);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.waitForTimeout(600);
  await shot(page, "m1.4-11-hud-zh");
});
