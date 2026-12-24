import { execFileSync, spawn, type ChildProcess } from "node:child_process";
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
  return status as {
    API_URL: string;
    SECRET_KEY: string;
    PUBLISHABLE_KEY: string;
  };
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
  for (const user of data.users.filter((u) => u.email?.endsWith(DOMAIN))) {
    known.add(user.id);
    await db.auth.admin.deleteUser(user.id);
  }
  // Open cases outlive their author on purpose, so the tests clear their own.
  if (known.size)
    localSql(`
      create temp table gone as select unnest(array['${[...known].join("','")}']::uuid[]) as id;
      insert into private.file_cleanup(bucket, path) select f.bucket, f.path from private.evidence_files f join private.evidence e on e.id = f.evidence_id where e.author_id in (table gone) on conflict do nothing;
      delete from private.evidence where author_id in (table gone);
      delete from private.suspensions where user_id in (table gone);
      delete from private.departed where user_id in (table gone);
      delete from private.cases where author_id in (table gone);`);
}
/** Ids of the accounts that these tests made. */
const known = new Set<string>();
/** The database container of the local Supabase, and nothing else. */
function localSql(sql: string) {
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_snowmate",
      "psql",
      "-XqU",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sql },
  );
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
  options: {
    motion?: boolean;
    video?: string;
    url?: string;
    email?: string;
  } = {},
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
    email =
      options.email ??
      `${name.toLowerCase()}-${randomBytes(4).toString("hex")}${DOMAIN}`;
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

export interface Member {
  name: string;
  id: string;
  email: string;
  password: string;
}
/** An account with a complete profile, made with server rights to keep the tests short. */
export async function createMember(name: string): Promise<Member> {
  const db = admin(),
    email = `${name.toLowerCase()}-${randomBytes(4).toString("hex")}${DOMAIN}`,
    password = randomBytes(12).toString("hex");
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const id = data.user.id;
  known.add(id);
  for (const { error: failed } of [
    await db
      .from("profiles")
      .insert({ id, display_name: name, home_region: "US-VT" }),
    await db
      .from("rider_private")
      .insert({ user_id: id, birth_date: "1994-03-02" }),
  ])
    if (failed) throw failed;
  return { name, id, email, password };
}
/** A plain client with a rider's own rights, to try what the app never offers. */
export async function clientFor(member: Member) {
  const { API_URL, PUBLISHABLE_KEY } = localBackend(),
    client = createClient(API_URL, PUBLISHABLE_KEY, {
      auth: { persistSession: false },
    });
  const { error } = await client.auth.signInWithPassword(member);
  if (error) throw error;
  return client;
}
export async function openApp(
  browser: Browser,
  member: Member,
  options: { motion?: boolean } = {},
) {
  const context = await browser.newContext({
      reducedMotion: options.motion ? "no-preference" : "reduce",
    }),
    page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.text().includes("Unexpected text node"))
      problems.push(message.text());
  });
  await page.goto("/account/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(member.email);
  await page.getByLabel("Password", { exact: true }).fill(member.password);
  await button(page, "Sign in").click();
  await expect(page.getByRole("tab", { name: "Community" })).toBeVisible();
  await page.getByRole("tab", { name: "Community" }).click();
  await expect(button(page, "Write a post").first()).toBeVisible();
  open.push({ name: member.name, page, email: member.email });
  return page;
}
let service: ChildProcess | null = null;
export async function startModeration() {
  const child = spawn(
    "pnpm",
    ["-s", "exec", "tsx", "services/moderator/src/main.ts"],
    {
      stdio: ["ignore", "pipe", "inherit"],
      detached: true,
    },
  );
  service = child;
  await new Promise<void>((resolve, reject) => {
    child.stdout.once("data", () => resolve());
    child.once("exit", () => reject(new Error("Moderation service stopped")));
  });
}
export function stopModeration() {
  // The whole group: pnpm starts the service as its own child.
  if (service?.pid) process.kill(-service.pid, "SIGTERM");
  service = null;
}
