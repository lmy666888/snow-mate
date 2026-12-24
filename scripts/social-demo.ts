/** Records two phones side by side: like, match, chat, block. Output stays in .local. */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import {
  button,
  fillProfile,
  find,
  removeTestRiders,
  saveProfile,
  signUp,
} from "../apps/mobile/tests/social/helpers";
async function main() {
  const out = ".local/social-demo";
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await removeTestRiders();
  const browser = await chromium.launch({ channel: "chromium" });
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const began: number[] = [];
  const riders = [];
  for (const name of ["Ada", "Bo"]) {
    began.push(Date.now());
    riders.push(
      await signUp(browser, name, {
        motion: true,
        video: `${out}/${name}`,
        url: "http://127.0.0.1:8082",
      }),
    );
  }
  const [ada, bo] = riders;
  await Promise.all([fillProfile(ada), fillProfile(bo, "1994-02-03")]);
  await saveProfile(bo);
  await saveProfile(ada);
  await bo.page.reload();
  await Promise.all([find(ada.page, "Bo"), find(bo.page, "Ada")]);
  async function drag(page: typeof ada.page, name: string) {
    const card = page.getByLabel(name, { exact: true });
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + 90, box.y + 140);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 142, { steps: 12 });
    await wait(250);
    await page.mouse.move(box.x + 240, box.y + 146, { steps: 45 });
    await wait(450);
    await page.mouse.up();
  }
  const start = Date.now();
  await wait(2500);
  await drag(ada.page, "Bo");
  await wait(1500);
  await drag(bo.page, "Ada");
  await expect(bo.page.getByText("You both said yes.")).toBeVisible();
  await wait(3200);
  await button(bo.page, "Say hello").click();
  await button(ada.page, "Matches and messages").click();
  await wait(1200);
  await ada.page.getByRole("button", { name: /Bo/ }).click();
  await wait(1000);
  async function say(page: typeof ada.page, text: string) {
    await page
      .getByLabel("Message", { exact: true })
      .pressSequentially(text, { delay: 45 });
    await button(page, "Send").click();
  }
  await say(ada.page, "First chair on Saturday?");
  await expect(
    bo.page.getByText("First chair on Saturday?").last(),
  ).toBeVisible();
  await wait(900);
  await say(bo.page, "See you at the lodge!");
  await expect(
    ada.page.getByText("See you at the lodge!").last(),
  ).toBeVisible();
  await wait(1500);
  await button(ada.page, "Safety").click();
  await wait(2500);
  await button(ada.page, "Block this rider").click();
  await wait(1500);
  await bo.page.goto("/discover/matches");
  await wait(2500);
  const end = Date.now();
  const videos = [];
  for (const { page } of riders) {
    const video = page.video()!;
    await page.context().close();
    videos.push(await video.path());
  }
  await browser.close();
  await removeTestRiders();
  const length = String((end - start) / 1000);
  const cut = (i: number) => [
    "-ss",
    String((start - began[i]) / 1000),
    "-t",
    length,
    "-i",
    videos[i],
  ];
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    ...cut(0),
    ...cut(1),
    "-filter_complex",
    "[0]pad=iw+12:ih:0:0:white[a];[a][1]hstack=inputs=2,pad=ceil(iw/2)*2:ceil(ih/2)*2",
    "-c:v",
    "libx264",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    `${out}/demo.mp4`,
  ]);
  console.log(`${out}/demo.mp4, ${length} s`);
}
void main();
