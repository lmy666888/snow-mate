import { expect, test } from "@playwright/test";

test("simulation page: label, timeline, drawings and known problems", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/lab/hardware");
  await page.getByRole("link", { name: "Simulation" }).click();
  await expect(page.getByText("SIMULATED FIRMWARE RUN")).toBeVisible();
  await expect(page.locator("#runs-table tbody tr")).toHaveCount(15);

  await page.selectOption("#run", "slow-card");
  await expect(page.locator("#run-issue")).toContainText("threshold of 500");
  await expect(page.locator(".strip")).toHaveCount(4);
  await expect(page.locator("#timeline")).toContainText("of 496");
  await page.locator("#timeline").hover();
  await expect(page.locator("#timeline-tip")).toContainText("Memory queue");
  await page.locator("#timeline").press("ArrowRight");
  await expect(page.locator("#timeline-tip")).toContainText("Card busy");

  await page.selectOption("#run", "power-cuts");
  await expect(page.locator("#run-issue")).toBeHidden();
  await expect(page.locator("#run-facts")).toContainText("power cut");

  const images = page.locator("main img");
  await expect(images).toHaveCount(6);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() => image.evaluate((e: HTMLImageElement) => e.naturalWidth))
      .toBeGreaterThan(100);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await testInfo.attach("simulation", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
  expect(errors).toEqual([]);
});
