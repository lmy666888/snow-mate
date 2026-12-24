import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RideDay } from "@snowmate/ride-track";
const day: RideDay = JSON.parse(
  fs.readFileSync("apps/mobile/src/features/coach/day/demoDay.json", "utf8"),
);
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
    if (!/^(http:\/\/127\.0\.0\.1:8081|data:|blob:)/.test(r.url()))
      outside.push(r.url());
  });
});
test.afterEach(() => {
  expect(problems).toEqual([]);
  // No map tiles, no upload of a track.
  expect(outside).toEqual([]);
});
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
async function shot(page: Page, name: string, height = 1500) {
  await page.evaluate(() => document.fonts.ready);
  await page.setViewportSize({ width: 393, height });
  // Let the longer page finish drawing.
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(review, `${name}.png`) });
  await page.setViewportSize({ width: 393, height: 852 });
}

test("day overview: totals, tap a run on the map, details, score curve", async ({
  page,
}) => {
  await page.goto("/coach");
  const map = page.getByTestId("ride-map");
  await expect(map).toBeVisible();
  await expect(
    page.getByText(`${(day.distanceM / 1000).toFixed(1)} km`),
  ).toBeVisible();
  await expect(page.getByText("SIMULATED", { exact: true })).toBeVisible();
  await expect(
    page.getByText("DEMO SCORE", { exact: true }).first(),
  ).toBeVisible();
  await shot(page, "m1.4-01-day", 2150);
  // A tap on the line itself, away from the other runs
  const detail = page.getByTestId("run-detail");
  await expect(detail).toHaveCount(0);
  const box = (await map.boundingBox())!;
  await map.click({
    position: { x: box.width * 0.71, y: box.height * 0.22 },
  });
  await expect(detail.getByText("Run 6 ★")).toBeVisible();
  await expect(detail.getByText("SIMULATED")).toBeVisible();
  await expect(button(page, "Run 6 ★")).toHaveAttribute("aria-pressed", "true");
  // The same run again closes it; an empty corner does nothing.
  await button(page, "Run 6 ★").click();
  await expect(detail).toHaveCount(0);
  await map.click({ position: { x: 6, y: box.height - 6 } });
  await expect(detail).toHaveCount(0);
  await button(page, "Run 4 !").click();
  await expect(detail.getByText(/Possible fall after/)).toBeVisible();
  await shot(page, "m1.4-02-run");
  await button(page, "Run 7").click();
  await expect(detail.getByText(/The signal was lost for/)).toBeVisible();
  // The curve selects the same runs.
  const curve = page.getByTestId("score-curve"),
    size = (await curve.boundingBox())!;
  await curve.click({
    position: { x: size.width * 0.1, y: size.height * 0.5 },
  });
  await expect(detail.getByText("Run 1", { exact: true })).toBeVisible();
  await expect(page.getByText(/Snowmate does not call for help/)).toBeVisible();
});

test("one press makes a ride card with numbers only", async ({ page }) => {
  await page.goto("/coach");
  await button(page, "Make a community ride card").click();
  const card = page.getByLabel(/^Ride result\. SIMULATED\./);
  await expect(card).toBeVisible();
  await expect(card).toHaveText(
    /^Ride resultSIMULATED10runs[\d,]+ mvertical\d+ km\/htop speed\d:\d\dtime$/,
  );
});

test("the picture has no map until asked, and then no ends", async ({
  page,
}) => {
  await page.goto("/coach");
  await button(page, "Make a picture of the day").click();
  const picture = page.getByTestId("day-picture");
  await expect(picture.getByText("SIMULATED")).toBeVisible();
  await expect(page.getByTestId("picture-map")).toHaveCount(0);
  await shot(page, "m1.4-03-picture", 852);
  await page
    .getByRole("switch", { name: "Show the shape of the runs" })
    .click();
  await expect(page.getByTestId("picture-map")).toBeVisible();
  await expect(picture).not.toContainText(/\d{1,2}:\d{2}\s?(AM|PM)|20\d\d/);
  await shot(page, "m1.4-04-picture-shape", 900);
  const download = page.waitForEvent("download");
  await button(page, "Save picture").click();
  const png = fs.readFileSync((await (await download).path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.length).toBeGreaterThan(5000);
});

test("Chinese, small screen: nothing is cut off or left in English", async ({
  page,
}) => {
  await page.goto("/profile/settings");
  await button(page, "简体中文").click();
  await page.goto("/coach");
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(page.getByText("你的一天")).toBeVisible();
  await button(page, "第 9 趟 !").click();
  await expect(page.getByText(/时可能摔倒/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await shot(page, "m1.4-05-zh");
});
