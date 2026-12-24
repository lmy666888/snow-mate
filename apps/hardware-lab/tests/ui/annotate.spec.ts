import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
  clip,
  FRAME_US,
  knockFrames,
  rideLog,
  toSensorUs,
} from "../ride-fixture";

const logFile = (options = {}) => ({
  name: "LOG00001.SMB",
  mimeType: "application/octet-stream",
  buffer: rideLog(options),
});
const videoFile = (name = "IMG_0001.webm") => ({
  name,
  mimeType: "video/webm",
  buffer: clip,
});
const time = (page: Page) => page.locator("#video-time");
async function open(page: Page, options = {}) {
  await page.goto("/lab/annotate");
  await page.setInputFiles("#log", logFile(options));
  await expect(page.locator("#status")).toContainText("2 possible triple");
  await page.setInputFiles("#video-file", videoFile());
  await expect(time(page)).toHaveText("Video 0.000 s");
}
async function show(page: Page, frame: number) {
  await page.locator("#seek").evaluate(
    (e: HTMLInputElement, s) => {
      e.value = `${s}`;
      e.dispatchEvent(new Event("input"));
    },
    (frame + 0.5) / 30,
  );
  // WebM stores whole milliseconds.
  await expect
    .poll(async () => {
      const shown = Number((await time(page).innerText()).split(" ")[1]);
      return Math.abs(shown - frame / 30) < 0.002;
    })
    .toBe(true);
}
async function mark(page: Page, event: "start" | "end", knocks = [1, 2, 3]) {
  await page.selectOption(`#knocks-${event}`, event === "start" ? "0" : "1");
  for (const k of knocks) {
    await show(page, knockFrames[k - 1 + (event === "end" ? 3 : 0)]);
    await page.locator(`#mark-${event}-${k}`).click();
    await expect(page.locator(`#mark-${event}-${k}`)).toContainText("ms");
  }
}
async function exported(page: Page, id = "#export") {
  const wait = page.waitForEvent("download");
  await page.locator(id).click();
  return JSON.parse(readFileSync(await (await wait).path(), "utf8"));
}

test("align, label with the keyboard, undo, reload, export and import", async ({
  page,
}, testInfo) => {
  const errors: string[] = [],
    external: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (
      ![`${testInfo.project.use.baseURL}/`, "blob:"].some((own) =>
        r.url().startsWith(own),
      ) ||
      r.postData()
    )
      external.push(r.url());
  });
  await open(page);
  await expect(page.locator("#origin")).toHaveText("● SYNTHETIC");

  // Not aligned: no labels from the video. One point: an explicit warning.
  await page.locator("#annotator").fill("A001");
  await page.locator("#mark-start").click();
  await expect(page.locator("#status")).toContainText("Align the video");
  await mark(page, "start");
  await expect(page.locator("#fit-badge")).toHaveText("OFFSET ONLY");
  await expect(page.locator("#fit-warnings")).toContainText(
    "Only one alignment point",
  );
  await mark(page, "end");
  await expect(page.locator("#fit-badge")).toHaveText("ALIGNED");
  await expect(page.locator("#fit-warnings li")).toHaveCount(0);
  await expect(page.locator("#fit")).toContainText(
    /sensor -(0\.9[89]|1\.00)\d %/,
  );

  // The cursor follows the video within one frame, far from the knocks too.
  for (const frame of [0, 300, 450, 839]) {
    await show(page, frame);
    const text = await page.locator("#sensor-time").innerText(),
      error = Number(text.split(" ")[1]) * 1e6 - toSensorUs(frame * FRAME_US);
    expect(Math.abs(error)).toBeLessThanOrEqual(FRAME_US);
  }
  // Frame keys move by exactly one frame.
  await show(page, 300);
  await page.locator("h2").first().click();
  await page.keyboard.press("ArrowRight");
  await expect(time(page)).toHaveText("Video 10.033 s");
  await page.keyboard.press("ArrowLeft");
  await expect(time(page)).toHaveText("Video 10.000 s");

  await page.keyboard.press("i");
  await show(page, 360);
  await page.keyboard.press("o");
  await page.keyboard.press("1");
  const rows = page.locator("#labels tr");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("Shift+Digit4");
  await expect(rows.first().getByLabel("Quality")).toHaveValue("4");
  await show(page, 420);
  await page.keyboard.press("o");
  await page.keyboard.press("q");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByLabel("Action")).toHaveValue("straight_glide");
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  // Typing must not trigger shortcuts, and markup stays text.
  const note = rows.first().getByLabel("Note");
  await note.fill("<b>1 i o</b>");
  await note.press("Tab");
  await expect(rows).toHaveCount(2);
  await rows.first().getByLabel("Start").fill("999");
  await rows.first().getByLabel("End").click();
  await expect(page.locator("#status")).toHaveClass("error");
  await expect(rows.first().getByLabel("Start")).not.toHaveValue("999");

  // The sensor cursor runs with the video. Escape leaves the field first.
  await page.keyboard.press("Escape");
  await show(page, 300);
  await page.keyboard.press("Space");
  await expect
    .poll(async () =>
      Number((await page.locator("#sensor-time").innerText()).split(" ")[1]),
    )
    .toBeGreaterThan(12.6);
  await page.keyboard.press("Space");
  await expect(page.locator("#play")).toHaveText("Play");
  await page.screenshot({
    path: testInfo.outputPath("annotate.png"),
    fullPage: true,
  });

  const saved = await exported(page);
  expect(saved.labels.map((l: { action: string }) => l.action)).toEqual([
    "heel_sideslip",
    "straight_glide",
  ]);
  const startError = saved.labels[0].startUs - toSensorUs(10e6);
  expect(Math.abs(startError)).toBeLessThanOrEqual(FRAME_US);

  await page.reload();
  await page.setInputFiles("#log", logFile());
  await expect(page.locator("#status")).toContainText("Restored 2 saved");
  await expect(rows.first().getByLabel("Note")).toHaveValue("<b>1 i o</b>");
  expect(await exported(page)).toEqual(saved);

  page.once("dialog", (d) => d.accept());
  await page.locator("#forget").click();
  await page.reload();
  await page.setInputFiles("#log", logFile());
  await expect(page.locator("#fit-badge")).toHaveText("NOT ALIGNED");
  await expect(rows).toHaveCount(0);
  const json = (value: unknown) => ({
    name: "ride.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
  await page.setInputFiles("#import", json({ ...saved, rider: "Alex" }));
  await expect(page.locator("#status")).toContainText("Import failed");
  await expect(rows).toHaveCount(0);
  await page.setInputFiles("#import", json(saved));
  await expect(rows).toHaveCount(2);
  await expect(page.locator("#fit-badge")).toHaveText("ALIGNED");

  // Labels of one recording must not land on another.
  await page.setInputFiles("#log", logFile({ sessionId: 7 }));
  await expect(rows).toHaveCount(0);
  await page.setInputFiles("#import", json(saved));
  await expect(page.locator("#status")).toContainText("different recording");
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
test("training export stays blocked until consent is recorded", async ({
  page,
}) => {
  await page.goto("/lab/annotate");
  await page.setInputFiles("#log", logFile({ real: true }));
  await expect(page.locator("#origin")).toHaveText("● REAL · UNVERIFIED");
  const training = page.locator("#training"),
    field = (name: string) => page.getByLabel(name, { exact: true });
  // Without a video, labels come from the curve.
  await page.locator("#annotator").fill("A001");
  await page.locator("#overview").click({ position: { x: 300, y: 20 } });
  await page.locator("#mark-start").click();
  await page.locator("#overview").click({ position: { x: 400, y: 20 } });
  await page.locator("#mark-end").click();
  await page.locator('[data-action="fall"]').click();
  await expect(page.locator("#labels tr")).toHaveCount(1);
  await field("Rider code").fill("Alex Li");
  await field("Rider code").press("Tab");
  await expect(page.locator("#status")).toContainText("must look like R001");
  await field("Rider code").fill("R001");
  await field("Rider code").press("Tab");
  await field("Level").selectOption("beginner");
  await field("Stance").selectOption("Goofy");
  await expect(page.locator("#blockers")).toHaveText(
    "Not usable for training: consent is not recorded.",
  );
  await expect(training).toBeDisabled();
  await field("Consent").selectOption("granted");
  await expect(page.locator("#status")).toContainText("needs recordedOn");
  await expect(field("Consent")).toHaveValue("not_recorded");
  await field("Consent date").fill("2026-12-22");
  await field("Consent form version").fill("v1");
  await field("Consent form version").press("Tab");
  await field("Consent").selectOption("granted");
  await expect(training).toBeEnabled();
  const file = await exported(page, "#training");
  expect(file.rides[0].origin).toBe("real_unverified");
  expect(file.rides[0].consent.status).toBe("granted");
  await field("Consent").selectOption("withdrawn");
  await expect(training).toBeDisabled();
});
test("a different or unreadable video never keeps the old alignment", async ({
  page,
}) => {
  await open(page);
  await mark(page, "start", [1]);
  await expect(page.locator("#fit-badge")).toHaveText("OFFSET ONLY");
  await page.setInputFiles("#video-file", videoFile("other.webm"));
  await expect(page.locator("#status")).toContainText("alignment was cleared");
  await expect(page.locator("#fit-badge")).toHaveText("NOT ALIGNED");
  await page.locator("#undo").click();
  await expect(page.locator("#fit-badge")).toHaveText("OFFSET ONLY");
  await expect(page.locator("#play")).toBeDisabled();
  await page.setInputFiles("#video-file", {
    ...videoFile(),
    buffer: Buffer.from("not a video"),
  });
  await expect(page.locator("#status")).toContainText("cannot play");
  // The policy blocks uploads even if code tried one.
  expect(
    await page.evaluate(() =>
      fetch("/lab/annotate", { method: "POST", body: "x" }).then(
        () => "sent",
        () => "blocked",
      ),
    ),
  ).toBe("blocked");
});
test("labels wait for review after the alignment changes", async ({ page }) => {
  await open(page);
  await mark(page, "start");
  await mark(page, "end");
  await page.locator("#annotator").fill("A001");
  await page.keyboard.press("Escape");
  for (const [frame, key] of [
    [300, "i"],
    [360, "o"],
    [360, "1"],
    [420, "o"],
    [420, "2"],
  ] as const) {
    await show(page, frame);
    await page.keyboard.press(key);
  }
  const rows = page.locator("#labels tr"),
    waiting = page.locator(".review").filter({ visible: true }),
    waitingIn = (row: number) =>
      rows.nth(row).locator(".review").filter({ visible: true }),
    sensor = page.locator("#sensor-time"),
    blockers = page.locator("#blockers");
  await expect(rows).toHaveCount(2);
  await expect(waiting).toHaveCount(0);
  await show(page, 420);
  const before = await sensor.innerText(),
    start = await rows.first().getByLabel("Start").inputValue();

  // Move one mark by three frames.
  await show(page, knockFrames[5] + 3);
  await page.locator("#mark-end-3").click();
  await expect(waiting).toHaveCount(2);
  await expect(rows.first().getByLabel("Start")).toHaveValue(start);
  await expect(blockers).toContainText("2 labels need review");
  await expect(blockers).toContainText("residual");
  // Labelling goes on; only the export is blocked.
  await rows.first().getByRole("button", { name: "Confirm" }).click();
  await expect(waiting).toHaveCount(1);
  await page.reload();
  await page.setInputFiles("#log", logFile());
  await expect(waiting).toHaveCount(1);
  // Without the video there is nothing to check a label against.
  await rows.nth(1).getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator("#status")).toContainText("Open the video");
  await expect(waiting).toHaveCount(1);

  await page.setInputFiles("#video-file", videoFile());
  await expect(time(page)).toHaveText("Video 0.000 s");
  await show(page, knockFrames[5]);
  await page.locator("#mark-end-3").click();
  // Back to the first alignment: the confirmed label is now the odd one out.
  await expect(waiting).toHaveCount(1);
  await expect(waitingIn(1)).toHaveCount(0);
  await page.locator("#undo").click();
  await expect(waitingIn(1)).toHaveCount(1);
  await page.locator("#redo").click();
  await expect(waitingIn(1)).toHaveCount(0);

  // Undo also restores where the shown frame lies on the sensor clock.
  await show(page, 420);
  await expect(sensor).toHaveText(before);
  await page.locator("#undo").click();
  await expect(sensor).not.toHaveText(before);
  await page.locator("#redo").click();
  await expect(sensor).toHaveText(before);
});
