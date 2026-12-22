import { test, expect } from "@playwright/test";
test("3D concept, complete simulated session, recovery, export, replay and presentation", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/lab/hardware");
  await expect(page.locator("#scene")).toHaveAttribute("data-ready", "true");
  await expect(page.locator("#scene canvas")).toBeVisible();
  await page.getByRole("button", { name: "Explode components" }).click();
  await expect(page.locator("#explode")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "IMU", exact: true }).click();
  await expect(page.locator("#part-info")).toContainText("BMI270");
  await page.getByRole("button", { name: "Connect virtual device" }).click();
  await expect(page.locator("#connection")).toHaveText("CONNECTED");
  await page.getByRole("button", { name: "Start session" }).click();
  await page.selectOption("#scenario", "Left carving turn");
  await expect(page.locator("#classification")).toHaveText("Left turn");
  await page.selectOption("#scenario", "Right carving turn");
  await expect(page.locator("#classification")).toHaveText("Right turn");
  await expect(page.locator("#turns")).toHaveText("2");
  await page.getByRole("button", { name: "Interrupt", exact: true }).click();
  await expect(page.locator("#connection")).toHaveText("DISCONNECTED");
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "Reconnect", exact: true }).click();
  await expect
    .poll(async () =>
      Number((await page.locator("#quality").innerText()).split("/")[1].trim()),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const clock = await page.locator("#clock").innerText();
  await page.waitForTimeout(250);
  expect(await page.locator("#clock").innerText()).toBe(clock);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.getByRole("button", { name: "End session", exact: true }).click();
  await expect(page.locator("#summary")).toContainText("Ended session");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const stream = await download.createReadStream();
  let content = "";
  for await (const chunk of stream!) content += chunk;
  const session = JSON.parse(content);
  expect(session.origin).toBe("simulated");
  expect(session.packets.length).toBeGreaterThan(5);
  const csvPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await csvPromise).suggestedFilename()).toMatch(/\.csv$/);
  await page.getByRole("button", { name: "Replay recording" }).click();
  await expect(page.locator("#status")).toContainText("Replaying");
  await expect(page.locator("#status")).toContainText("Replay complete", {
    timeout: 15000,
  });
  await page.getByRole("button", { name: "Presentation mode" }).click();
  await expect(page.locator("#presentation")).toBeVisible();
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.locator("#step-title")).toContainText(
    "Internal components",
  );
  await expect(
    page.getByText("SIMULATED DATA", { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("presentation.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Exit", exact: true }).click();
  await page.screenshot({
    path: testInfo.outputPath("dashboard.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
test("reset applies all rates and seed; controls remain functional at 16:9", async ({
  page,
}) => {
  await page.goto("/lab/hardware");
  for (const hz of ["25", "50", "100"]) {
    await page.selectOption("#hz", hz);
    await page.locator("#seed").fill("71");
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("button", { name: "Connect virtual device" }).click();
    await page.getByRole("button", { name: "Start session" }).click();
    await expect
      .poll(async () =>
        Number(
          (await page.locator("#quality").innerText()).split("/")[0].trim(),
        ),
      )
      .toBeGreaterThan(5);
    await page.getByRole("button", { name: "End session" }).click();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("stationary start calibrates roll; stance and speed reference are applied", async ({
  page,
}) => {
  await page.goto("/lab/hardware");
  await page.selectOption("#stance", "Goofy");
  await page.selectOption("#speed-reference", "on");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByRole("button", { name: "Connect virtual device" }).click();
  await page.getByRole("button", { name: "Start session" }).click();
  await expect(page.locator("#attitude-note")).toContainText("Hold still");
  await expect(page.locator("#angles")).toContainText("Roll —");
  await expect(page.locator("#attitude-note")).toContainText(
    "Flat · speed-aided · vs horizontal, not snow",
  );
  await page.selectOption("#scenario", "Left carving turn");
  await expect(page.locator("#attitude-note")).toContainText("Toe edge");
  await expect(page.locator("#angles")).toContainText(/Roll -[23]\d\.\d°/);
  await expect(page.locator("#timing")).toContainText("50.00 Hz");
  await expect(
    page.getByText("SIMULATED DATA", { exact: false }),
  ).toBeVisible();
});
