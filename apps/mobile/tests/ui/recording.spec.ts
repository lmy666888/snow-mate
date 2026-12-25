import path from "node:path";
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { DEMO_DAY } from "../../../../packages/ride-track/src/synthetic";
import { writeSyntheticDay } from "../../../../packages/ride-recording/src/synthetic";
/** The browser cannot record. These tests put a stand-in in the place of the native
 * module and give it a generated file, so that the real screens read real bytes. */
const ID = "ride-20270105-093000",
  review = path.resolve(".local/review/recording");
fs.mkdirSync(review, { recursive: true });
let problems: string[] = [],
  outside: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  outside = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:8081|data:|blob:)/.test(r.url()))
      outside.push(r.url());
  });
});
test.afterEach(() => {
  expect(problems).toEqual([]);
  // A track never leaves the phone by itself.
  expect(outside).toEqual([]);
});
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function shot(page: Page, name: string, height = 852) {
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(review, `${name}.png`) });
}
async function standIn(
  page: Page,
  bytes: Uint8Array,
  check: Record<string, unknown> = {},
) {
  await page.route("**/test.snowride", (route) =>
    route.fulfill({
      body: Buffer.from(bytes),
      contentType: "application/octet-stream",
    }),
  );
  await page.addInitScript(
    ({ id, size, change }) => {
      const phone = {
        supported: true,
        simulator: false,
        services: true,
        location: "undetermined",
        precise: true,
        motion: "undetermined",
        notifications: "undetermined",
        lowPower: false,
        freeBytes: 50e9,
        battery: 0.9,
        barometer: true,
        accelerometer: true,
        gyroscope: true,
        ...change,
      };
      let startedAtMs = 0;
      const module = {
        check: async () => ({ ...phone }),
        askPermissions: async () => ({
          ...phone,
          location: "granted",
          motion: "granted",
          notifications: "granted",
        }),
        start: async () => {
          startedAtMs = Date.now() - 3_725_000;
          return id;
        },
        stop: async () => {
          startedAtMs = 0;
        },
        status: async () =>
          startedAtMs
            ? {
                recording: true,
                id,
                startedAtMs,
                nowMs: Date.now(),
                bytes: 12_600_000,
                agesS: { gps: 0.4, acceleration: 0.01, rotation: 42 },
                accuracyM: 6.2,
                battery: 0.83,
                problem: null,
              }
            : { recording: false },
        list: async () => [
          {
            id,
            uri: `${location.origin}/test.snowride`,
            bytes: size,
          },
        ],
        remove: async () => {},
        openSettings: async () => {},
      };
      // On the web Expo looks for modules only here.
      Object.assign(globalThis, {
        ExpoDomWebView: { expoModulesProxy: { RideRecorder: module } },
      });
    },
    { id: ID, size: bytes.length, change: check },
  );
}
function generated(steps = DEMO_DAY.slice(0, 12)) {
  const parts: Uint8Array[] = [];
  // The app stops for a while during the second lift, and says that it is a real file.
  writeSyntheticDay(
    steps,
    3,
    (b) => parts.push(b),
    [[1180, 1330]],
    "real_unverified",
  );
  return Uint8Array.from(Buffer.concat(parts));
}

test("without the native module every page explains itself", async ({
  page,
}) => {
  for (const url of [
    "/coach/record",
    "/coach/recordings",
    `/coach/recording?id=${ID}`,
    `/coach/replay?recording=${ID}&run=1`,
  ]) {
    await page.goto(url);
    await expect(page.getByText("This needs the installed app.")).toBeVisible();
  }
  await page.goto("/coach");
  await button(page, "Open the recorder").click();
  await expect(page.getByText("This needs the installed app.")).toBeVisible();
  await expect(button(page, "Start recording")).toHaveCount(0);
});

test("reasons not to start are said first", async ({ page }) => {
  await standIn(page, new Uint8Array(), {
    location: "granted",
    precise: false,
    lowPower: true,
    freeBytes: 0.2e9,
  });
  await page.goto("/coach/record");
  await expect(page.getByText("FIX THIS FIRST")).toHaveCount(2);
  await expect(page.getByText(/Precise Location is off/)).toBeVisible();
  await expect(page.getByText(/almost full/)).toBeVisible();
  await expect(page.getByText(/Low Power Mode is on/)).toBeVisible();
  await expect(button(page, "Start recording")).toBeDisabled();
  await shot(page, "blocked");
});

test("record, stop by holding, self check, real day and replay", async ({
  page,
}) => {
  await standIn(page, generated());
  await page.goto("/coach/record");
  await button(page, "Start recording").click();
  await expect(page.getByTestId("elapsed")).toHaveText(/^1:02:0\d$/);
  await expect(page.getByText("± 6 m")).toBeVisible();
  await expect(page.getByText("42 s ago")).toBeVisible();
  await expect(page.getByText("12.6 MB")).toBeVisible();
  await expect(page.getByText("83%")).toBeVisible();
  await shot(page, "running");
  // A tap is not enough.
  const stop = page.getByTestId("hold-to-stop"),
    box = (await stop.boundingBox())!;
  await stop.click();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("elapsed")).toBeVisible();
  await page.mouse.move(box.x + 100, box.y + 30);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("elapsed")).toBeVisible();
  await page.waitForTimeout(900);
  await page.mouse.up();

  const check = page.getByTestId("self-check");
  await expect(check).toBeVisible({ timeout: 60_000 });
  await expect(check.getByText(/^(99|100)\.\d a second$/)).toHaveCount(2);
  await expect(
    check.getByText(/Nothing at all was recorded for 2:3\d, in 1 pauses/),
  ).toBeVisible();
  // Real data and the demo cannot be taken for each other.
  await expect(
    page.getByText("MY RECORDING", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("SIMULATED", { exact: true })).toHaveCount(0);
  await expect(page.getByText("DEMO SCORE").first()).toBeVisible();
  await expect(page.getByText(/invented mountain/)).toHaveCount(0);
  await expect(button(page, "Make a community ride card")).toHaveCount(0);
  await expect(button(page, "Make a picture of the day")).toHaveCount(0);
  await expect(page.getByTestId("track-view")).toBeVisible();
  await shot(page, "day", 3600);

  await button(page, "Run 1 ★").or(button(page, "Run 1")).first().click();
  await button(page, "Replay this run").click();
  const replay = page.getByTestId("replay");
  await expect(replay).not.toHaveAttribute("aria-busy", "true", {
    timeout: 60_000,
  });
  // A mountain made from the ride, and it says so. Never the demo's mountain.
  await expect(
    replay.getByText("Made from your ride. Not a real map."),
  ).toBeVisible();
  await expect(page.getByText(/Never use this to find your way/)).toBeVisible();
  await expect(page.getByText(/invented/i)).toHaveCount(0);
  await expect(page.getByText("SIMULATED", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("replay-light")).toHaveText(
    /^(Early morning|Sunset|Night ride): this run began at \d+:\d\d.*on the phone's clock/,
  );
  await button(page, "Play").click();
  await expect(page.getByTestId("replay-time")).not.toHaveText(/^0:00/);
  await button(page, "Pause").click();
  await expect(page.getByTestId("replay-now")).toHaveText(/^\d+ km\/h$/);
  await shot(page, "replay", 1300);
  // Simulated glasses belong to the demo.
  await button(page, "Rider's eyes").click();
  await expect(page.getByTestId("hud")).toHaveCount(0);
  await expect(
    replay.getByText("Made from your ride. Not a real map."),
  ).toBeVisible();
});

test("without WebGL a recorded run plays as a line and a height", async ({
  page,
}) => {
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
  await standIn(page, generated());
  await page.goto(`/coach/replay?recording=${ID}&run=1`);
  await expect(page.getByText(/WebGL is missing/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId("track-now")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByTestId("ride-map")).toHaveCount(0);
  await expect(page.getByText("SIMULATED", { exact: true })).toHaveCount(0);
  await expect(page.getByText("MY RECORDING", { exact: true })).toBeVisible();
  await button(page, "Play").click();
  await expect(page.getByTestId("replay-time")).not.toHaveText(/^0:00/);
  await button(page, "Pause").click();
  await expect(page.getByTestId("replay-now")).toHaveText(/^\d+ km\/h$/);
  await shot(page, "replay-flat");
});

test("a walk without runs still shows the way, in Chinese on a small screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await standIn(page, generated([{ kind: "walk", metres: 1500 }]));
  await page.goto("/profile/settings");
  await button(page, "简体中文").click();
  await page.goto(`/coach/recording?id=${ID}`);
  await expect(page.getByText(/没有识别到滑行/)).toBeVisible();
  await expect(page.getByTestId("track-view")).toBeVisible();
  await expect(page.getByText("我的真实记录")).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await shot(page, "walk-zh", 2400);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/coach/record");
  await button(page, "开始记录").click();
  await expect(page.getByText("正在记录")).toBeVisible();
  await shot(page, "running-zh");
});

test("data curves: drag, read four values, zoom, gaps and screen reader", async ({
  page,
}) => {
  await standIn(page, generated());
  await page.goto(`/coach/recording?id=${ID}`);
  const chart = page.getByTestId("chart-push"),
    value = (name: string) => page.getByTestId(`curve-${name}`),
    time = page.getByTestId("curve-time");
  await expect(chart).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/At rest this is about 1 g/)).toBeVisible();
  // One axis: the line stands at the same place in all four.
  const cursors = async () => {
    const all = await Promise.all(
      ["speed", "altitude", "push", "turn"].map((n) =>
        page.getByTestId(`cursor-${n}`).boundingBox(),
      ),
    );
    return new Set(all.map((b) => Math.round(b!.x)));
  };
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!,
    y = box.y + box.height / 2,
    x = (share: number) => box.x + box.width * share;
  const before = await time.textContent();
  await page.mouse.move(x(0.6), y);
  await page.mouse.down();
  await page.mouse.move(x(0.65), y, { steps: 4 });
  await page.mouse.move(x(0.7), y, { steps: 4 });
  await expect(time).not.toHaveText(before!);
  await expect(value("speed")).toHaveText(/^\d+\.\d km\/h$/);
  await expect(value("altitude")).toHaveText(/^\d+ m$/);
  await expect(value("push")).toHaveText(
    /^highest \d+\.\d\d g · average \d+\.\d\d g$/,
  );
  await expect(value("turn")).toHaveText(/^highest \d+°\/s · average \d+°\/s$/);
  expect((await cursors()).size).toBe(1);
  expect(Math.abs([...(await cursors())][0]! - x(0.7))).toBeLessThan(4);
  await page.mouse.up();
  await shot(page, "curves", 2600);
  await page.setViewportSize({ width: 393, height: 852 });

  // The app was off from 19:39 to 22:10 of 48:59.
  await chart.click({
    position: { x: (box.width * 1255) / 2939, y: box.height / 2 },
  });
  await expect(value("speed")).toHaveText("No valid GPS");
  await expect(value("push")).toHaveText("No data");
  await expect(value("turn")).toHaveText("No data");
  // Two pieces, each an area and a line. Nothing joins them.
  await expect(chart.locator("path")).toHaveCount(4);
  await expect(page.getByTestId("chart-speed").locator("path")).toHaveCount(2);
  await button(page, "Zoom in around this moment").click();
  await button(page, "Zoom in around this moment").click();
  await button(page, "Zoom in around this moment").click();
  await expect(page.getByTestId("curve-span")).toHaveText(
    /^20:\d\d – 21:\d\d$/,
  );
  await expect(page.getByTestId("chart-speed")).toContainText("No valid GPS");
  await expect(page.getByTestId("chart-push")).toContainText("No data");
  await button(page, "Show the whole recording").click();
  await expect(page.getByTestId("curve-span")).toHaveText("0:00 – 48:59");
  await expect(button(page, "Earlier")).toHaveCount(0);

  // A screen reader hears the time and all four values from one control.
  const slider = page.getByRole("slider", { name: "Time in the recording" });
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    /^\d+:\d\d\. Speed: .+\. Altitude: .+\. Acceleration: .+\. Rotation: .+$/,
  );
  await expect(
    page.getByRole("img", { name: /^Speed curve, 0 – \d+ km\/h$/ }),
  ).toBeVisible();
});

test("data curves in Chinese with large text on a small screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await standIn(page, generated());
  await page.goto("/profile/settings");
  await button(page, "简体中文").click();
  await page.goto(`/coach/recording?id=${ID}`);
  const curves = page.getByTestId("curves");
  await expect(curves).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("数据曲线")).toBeVisible();
  await expect(curves.getByText(/静止时约为 1 g/)).toBeVisible();
  await expect(page.getByTestId("curve-turn")).toHaveText(
    /^最大 \d+ 度\/秒 · 平均 \d+ 度\/秒$/,
  );
  // As the largest ordinary text size of the phone does it.
  await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("#root *")].map(
      (e) => [e, getComputedStyle(e)] as const,
    );
    const sizes = all.map(
      ([e, s]) =>
        [e, parseFloat(s.fontSize), parseFloat(s.lineHeight)] as const,
    );
    for (const [e, size, line] of sizes) {
      e.style.fontSize = `${size * 1.5}px`;
      if (line) e.style.lineHeight = `${line * 1.5}px`;
    }
  });
  const outside = await curves.evaluate((root) => {
    const edge = root.getBoundingClientRect();
    return [...root.querySelectorAll("*")]
      .filter((e) => e.getBoundingClientRect().right > edge.right + 2)
      .map((e) => e.textContent);
  });
  expect(outside).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await shot(page, "curves-zh-large", 3600);
});

test("a file with a damaged beginning opens in every view and says so", async ({
  page,
}) => {
  const bytes = generated(DEMO_DAY.slice(0, 8));
  bytes.fill(0, 0, 1024);
  await standIn(page, bytes);
  await page.goto(`/coach/recording?id=${ID}`);
  const check = page.getByTestId("self-check");
  await expect(
    check.getByText(/The beginning of this file is damaged/),
  ).toBeVisible({ timeout: 60_000 });
  await expect(check.getByText("No data")).toHaveCount(0);
  await expect(check.getByText(/A small part of the file/)).toHaveCount(0);
  for (const name of ["speed", "altitude", "push", "turn"])
    await expect(
      page.getByTestId(`chart-${name}`).locator("path").first(),
    ).toBeVisible();
  await expect(page.getByText("Your day")).toBeVisible();
  await expect(button(page, "Run 1")).toBeVisible();
  // An unknown origin counts as real and unchecked, never as a demo.
  await expect(page.getByText("MY RECORDING").first()).toBeVisible();
  await expect(page.getByText("SIMULATED")).toHaveCount(0);
});
