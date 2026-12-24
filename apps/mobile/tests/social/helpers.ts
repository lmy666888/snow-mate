import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
const DOMAIN = "@e2e.snowmate.test";
function localBackend() {
  const out = execFileSync(
    "pnpm",
    ["-s", "exec", "supabase", "status", "-o", "json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const status = JSON.parse(
    out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1),
  );
  if (new URL(status.API_URL).hostname !== "127.0.0.1")
    throw new Error("These tests only run against the local Supabase");
  return status as { API_URL: string; SECRET_KEY: string };
}
/** Server rights, for cleaning up test accounts and moving time. Never part of the app. */
export function admin() {
  const { API_URL, SECRET_KEY } = localBackend();
  return createClient(API_URL, SECRET_KEY, { auth: { persistSession: false } });
}
export async function removeTestRiders() {
  const db = admin();
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  for (const user of data.users.filter((u) => u.email?.endsWith(DOMAIN)))
    await db.auth.admin.deleteUser(user.id);
}
export interface Rider {
  name: string;
  page: Page;
  email: string;
}
const open: Rider[] = [];
const problems: string[] = [];
/** A failed test leaves a picture of every rider's screen. */
export async function closeRiders(failed: boolean, dir: string) {
  for (const { name, page } of open.splice(0)) {
    if (failed) await page.screenshot({ path: `${dir}/${name}.png` });
    await page.context().close();
  }
  expect(problems.splice(0)).toEqual([]);
}
export const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
export async function signUp(
  browser: Browser,
  name: string,
  options: { motion?: boolean; video?: string; url?: string } = {},
): Promise<Rider> {
  const context = await browser.newContext({
    reducedMotion: options.motion ? "no-preference" : "reduce",
    // The test runner sets these by itself; the demo script does not.
    ...(options.url && {
      baseURL: options.url,
      viewport: { width: 393, height: 852 },
      isMobile: true,
      hasTouch: true,
    }),
    ...(options.video && {
      recordVideo: { dir: options.video, size: { width: 393, height: 852 } },
    }),
  });
  const page = await context.newPage(),
    email = `${name.toLowerCase()}-${randomBytes(4).toString("hex")}${DOMAIN}`;
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.text().includes("Unexpected text node"))
      problems.push(message.text());
  });
  await page.goto("/account/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill(randomBytes(12).toString("hex"));
  await button(page, "Create test account").click();
  await expect(page.getByLabel("Display name")).toBeVisible();
  open.push({ name, page, email });
  return { name, page, email };
}
export async function fillProfile(
  { page, name }: Rider,
  birth = "1996-05-04",
  resort = "Stowe Mountain",
) {
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Birth date (YYYY-MM-DD)").fill(birth);
  await button(page, "Freeride").click();
  await button(page, resort).click();
  await button(page, "Morning").click();
}
export async function saveProfile({ page }: Rider) {
  await button(page, "Save profile").click();
  await expect(page.getByRole("tab", { name: "Riding buddies" })).toBeVisible();
}
/** Passes other local riders until the wanted one is on top. */
export async function find(page: Page, name: string) {
  const card = page.getByLabel(name, { exact: true });
  for (let i = 0; i < 20 && !(await card.isVisible()); i++) {
    await expect(
      button(page, "Pass rider").or(button(page, "Look again")),
    ).toBeVisible();
    if (await card.isVisible()) break;
    if (await button(page, "Look again").isVisible())
      await button(page, "Look again").click();
    else await button(page, "Pass rider").click();
  }
  await expect(card).toBeVisible();
  return card;
}
