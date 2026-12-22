import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { crc32 } from "../../../../tools/motion-log/src/parse";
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
  await expect(page.locator("#part-info")).toContainText("ICM-45686");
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

/** The committed fixture is marked synthetic. Marking a copy as a sensor log,
 * in memory only, exercises the label that real recordings get. */
function sensorLog() {
  const bytes = new Uint8Array(
    readFileSync(
      new URL(
        "../../../../tools/motion-log/tests/fixtures/dropped.smb",
        import.meta.url,
      ),
    ),
  );
  bytes[41] = 0;
  new DataView(bytes.buffer).setUint32(
    508,
    crc32(bytes.subarray(0, 508)),
    true,
  );
  return Buffer.from(bytes);
}
const upload = (name: string, buffer: Buffer) => ({
  name,
  mimeType: "application/octet-stream",
  buffer,
});
test("an imported pod log is labelled real and unverified, never simulated", async ({
  page,
}, testInfo) => {
  await page.goto("/lab/hardware");
  const badge = page.locator("#origin-badge");
  await expect(badge).toHaveText("● SIMULATED DATA");
  await page.setInputFiles("#import", upload("LOG00001.SMB", sensorLog()));
  await expect(badge).toHaveText("● REAL · UNVERIFIED");
  await expect(page.getByText("SIMULATED DATA")).toHaveCount(0);
  await expect(page.locator("#import-report")).toContainText(
    "987 samples · 13 missing (1.300 %)",
  );
  await expect(page.locator("#battery-note")).toHaveText("Not recorded");
  for (const id of ["connect", "start", "reset", "replay", "json", "csv"])
    await expect(page.locator(`#${id}`)).toBeDisabled();
  await page.selectOption("#import-speed", "4");
  await page.getByRole("button", { name: "Replay import" }).click();
  await expect(page.locator("#status")).toContainText("replayed to the end");
  await expect(page.locator("#quality")).toHaveText("987 / 13 / 0");
  await expect(page.locator("#angles")).toContainText(/Roll -?0\.\d°/);
  await expect(page.locator("#attitude-note")).not.toContainText("edge");
  await expect(badge).toHaveText("● REAL · UNVERIFIED");
  await page.screenshot({
    path: testInfo.outputPath("import.png"),
    fullPage: true,
  });
  // A bad file must not change what is on screen or how it is labelled.
  await page.setInputFiles("#import", upload("BAD.SMB", Buffer.alloc(2048)));
  await expect(page.locator("#status")).toContainText("Import failed");
  await expect(badge).toHaveText("● REAL · UNVERIFIED");
  await page.getByRole("button", { name: "Close import" }).click();
  await expect(badge).toHaveText("● SIMULATED DATA");
  await expect(page.locator("#connect")).toBeEnabled();
});
test("a synthetic fixture is not presented as real", async ({ page }) => {
  await page.goto("/lab/hardware");
  await page.setInputFiles(
    "#import",
    "tools/motion-log/tests/fixtures/normal.smb",
  );
  await expect(page.locator("#origin-badge")).toHaveText(
    "● SYNTHETIC TEST FILE",
  );
  await expect(page.getByText("REAL · UNVERIFIED")).toHaveCount(0);
});
