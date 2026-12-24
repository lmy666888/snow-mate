import { expect, test } from "@playwright/test";
import {
  admin,
  button,
  clientFor,
  closeRiders,
  createMember,
  openApp,
  removeTestRiders,
  signUp,
  startModeration,
  stopModeration,
} from "./helpers";
test.beforeEach(removeTestRiders);
// eslint-disable-next-line no-empty-pattern -- Playwright needs the first argument destructured
test.afterEach(async ({}, info) => {
  stopModeration();
  await closeRiders(info.status !== info.expectedStatus, info.outputDir);
});
test.afterAll(removeTestRiders);
test("the first page leads to an account, and the form says what is missing", async ({
  browser,
}) => {
  const { page } = await signUp(browser, "Ada"),
    save = button(page, "Save profile");
  await expect(save).toBeDisabled();
  await expect(page.getByText("Enter a display name.")).toBeVisible();
  await expect(page.getByText("Enter your birth date.")).toBeVisible();
  await page.getByLabel("Display name").fill("x".repeat(61));
  await expect(
    page.getByText("A display name can have up to 60 characters."),
  ).toBeVisible();
  await page.getByLabel("Display name").fill("Ada");
  const birth = page.getByLabel("Birth date (YYYY-MM-DD)");
  await birth.fill("5/4/1996");
  await expect(
    page.getByText("Enter a real date, such as 1998-01-31."),
  ).toBeVisible();
  await birth.fill("1996-5-4");
  await expect(page.getByText("Read as 1996-05-04")).toBeVisible();
  await save.click();
  await expect(page.getByRole("tab", { name: "Riding buddies" })).toBeVisible();
  // The profile tab shows this rider, not the demo identity.
  await page.getByRole("tab", { name: "Profile" }).click();
  await expect(page.getByText("Ada", { exact: true }).last()).toBeVisible();
  await expect(page.getByText("Alex Morgan")).toHaveCount(0);
  await button(page, "Edit your profile").click();
  await expect(page.getByText("1996-05-04")).toBeVisible();
  await page.goto("/welcome");
  await button(page, "Find my mountain crew").click();
  await expect(page).toHaveURL(/account\/sign-in/);
});
test("a rider who joins later appears without a tap", async ({ browser }) => {
  // A region of their own, so that no other local rider fills the list.
  const region = { home_region: "CA-AB" },
    ada = await createMember("Ada"),
    db = admin();
  await db.from("profiles").update(region).eq("id", ada.id);
  await db
    .from("user_preferences")
    .upsert({ user_id: ada.id, search_regions: ["CA-AB"] });
  const page = await openApp(browser, ada);
  await page.getByRole("tab", { name: "Discover" }).click();
  await expect(page.getByText("You have seen everyone for now.")).toBeVisible();
  const bo = await createMember("Bo");
  await db.from("profiles").update(region).eq("id", bo.id);
  await expect(page.getByLabel("Bo", { exact: true })).toBeVisible();
  await button(page, "Pass rider").click();
  await expect(page.getByText("You have seen everyone for now.")).toBeVisible();
});
test("a double tap on like agrees with the server, and a lost server is named soon", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
  ]);
  const db = admin(),
    author = await clientFor(bo);
  const { data } = await author
    .from("posts")
    .insert({ author_id: bo.id, body: "Tap twice" })
    .select("id")
    .single();
  await startModeration();
  await author.rpc("submit_post", { target: data!.id });
  const state = async () =>
    (await db.from("posts").select("state").eq("id", data!.id).single()).data
      ?.state;
  await expect.poll(state).toBe("published");
  const page = await openApp(browser, ada);
  await page.goto(`/community/post?id=${data!.id}`);
  const likes = async () =>
    (await db.from("post_likes").select("user_id").eq("post_id", data!.id)).data
      ?.length;
  await button(page, "Like post").dblclick();
  const mark = page.getByRole("button", { name: /^(Unl|L)ike post$/ });
  // Both sides must settle on the same number and stay there.
  const agree = async () => {
    await page.waitForLoadState("networkidle");
    const shown = Number(await mark.innerText());
    expect(await likes()).toBe(shown);
    return shown;
  };
  await expect(agree).toPass({ timeout: 10_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Slower taps switch it off and on; the last one counts, whatever answers first.
  const before = await agree();
  for (let i = 0; i < 3; i++) {
    await mark.click();
    await expect(mark).toHaveText(String((before + i + 1) % 2));
  }
  await expect(agree).toPass({ timeout: 10_000 });
  expect(await agree()).toBe((before + 1) % 2);
  await page.route("**/rest/v1/**", (route) => route.abort());
  await page.goto("/account/setup");
  await expect(page.getByText("Can't reach the server.")).toBeVisible({
    timeout: 5000,
  });
});
test("a suspended rider is told so and can reach the appeal", async ({
  browser,
}) => {
  const [ada, bo, mod] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
    createMember("Mod"),
  ]);
  const page = await openApp(browser, ada);
  const db = admin();
  await db.rpc("set_admin", { target: mod.id, granted: true });
  const reporter = await clientFor(bo);
  const report = await reporter.from("reports").insert({
    reporter_id: bo.id,
    target_id: ada.id,
    reason: "Made me uncomfortable",
  });
  expect(report.error).toBeNull();
  const judge = await clientFor(mod),
    { data: queue } = await judge.rpc("admin_queue"),
    target = (queue as { id: string; kind: string }[]).find(
      (c) => c.kind === "rider",
    )!.id;
  await judge.rpc("admin_open_case", { target });
  const decided = await judge.rpc("admin_decide", {
    target,
    outcome: "suspend",
    reason: "harassment",
  });
  expect(decided.error).toBeNull();
  for (const path of ["/discover", "/community", "/community/create"]) {
    await page.goto(path);
    await expect(
      page.getByText("Your account is suspended.").first(),
    ).toBeVisible();
  }
  await button(page, "See my notices").click();
  await expect(button(page, "Appeal")).toBeVisible();
  // Own data and settings stay open.
  await page.goto("/account/data");
  await expect(button(page, "Download my data")).toBeVisible();
});
