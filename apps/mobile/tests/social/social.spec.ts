import { expect, test } from "@playwright/test";
import {
  admin,
  button,
  closeRiders,
  fillProfile,
  find,
  removeTestRiders,
  saveProfile,
  signUp,
} from "./helpers";
test.beforeEach(removeTestRiders);
// eslint-disable-next-line no-empty-pattern -- Playwright needs the first argument destructured
test.afterEach(({}, info) =>
  closeRiders(info.status !== info.expectedStatus, info.outputDir),
);
test.afterAll(removeTestRiders);
test("mutual like, match, chat, then a block hides both riders", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    signUp(browser, "Ada"),
    signUp(browser, "Bo"),
  ]);
  await Promise.all([fillProfile(ada), fillProfile(bo, "1994-02-03")]);
  await saveProfile(ada);
  await saveProfile(bo);
  // One like is not a match.
  await button(ada.page, "Look again").click();
  await find(ada.page, "Bo");
  await expect(
    ada.page.getByText("You both ride Stowe Mountain"),
  ).toBeVisible();
  await expect(
    ada.page.getByText("Age is self-declared, not verified."),
  ).toBeVisible();
  await expect(ada.page.getByText(/\d+ (km|mi)\b/)).toHaveCount(0);
  await button(ada.page, "Like rider").click();
  await expect(
    ada.page.getByText("You have seen everyone for now."),
  ).toBeVisible();
  await button(ada.page, "Matches and messages").click();
  await expect(
    ada.page.getByText("A connection starts with two likes."),
  ).toBeVisible();
  // The second like is.
  await find(bo.page, "Ada");
  await button(bo.page, "Like rider").click();
  await expect(bo.page.getByText("You both said yes.")).toBeVisible();
  await button(bo.page, "Say hello").click();
  // Ada's list updates by itself.
  await ada.page.getByRole("button", { name: /Bo/ }).click();
  // Bo lets Ada speak first; the server holds Bo back until then.
  await button(bo.page, "Ada").click();
  await expect(
    bo.page.getByText("Ada says hello first. You can write after that."),
  ).toBeVisible();
  await bo.page.getByLabel("Message", { exact: true }).fill("Too early");
  await expect(button(bo.page, "Send")).toBeDisabled();
  await ada.page
    .getByLabel("Message", { exact: true })
    .fill("First chair on Saturday?");
  await button(ada.page, "Send").click();
  await expect(bo.page.getByText("First chair on Saturday?")).toBeVisible();
  await bo.page.getByLabel("Message", { exact: true }).fill("See you there");
  await button(bo.page, "Send").click();
  await expect(ada.page.getByText("See you there").last()).toBeVisible();
  await expect(
    ada.page.getByText(/busy public place and tell a friend/),
  ).toBeVisible();
  // 24 hours later the rider who owes an answer is reminded.
  const db = admin();
  const { data: rows } = await db
    .from("messages")
    .select("id,conversation_id,created_at")
    .in("body", ["First chair on Saturday?", "See you there"]);
  expect(rows).toHaveLength(2);
  for (const row of rows!)
    await db
      .from("messages")
      .update({
        created_at: new Date(
          Date.parse(row.created_at) - 25 * 3600_000,
        ).toISOString(),
      })
      .eq("id", row.id);
  await ada.page.reload();
  await expect(
    ada.page.getByText("Waiting for your reply for over 24 hours."),
  ).toBeVisible();
  await bo.page.reload();
  await expect(
    bo.page.getByText("No reply yet. They may be on the mountain."),
  ).toBeVisible();
  // Ada blocks Bo: nothing of the other is left on either side.
  await button(ada.page, "Safety").click();
  await button(ada.page, "Block this rider").click();
  await expect(
    ada.page.getByText("A connection starts with two likes."),
  ).toBeVisible();
  await bo.page.reload();
  await expect(bo.page.getByText("Conversation unavailable.")).toBeVisible();
  await expect(bo.page.getByText("See you there")).toHaveCount(0);
  for (const [me, other] of [
    [ada, "Bo"],
    [bo, "Ada"],
  ] as const) {
    await me.page.goto("/discover/matches");
    await expect(
      me.page.getByText("A connection starts with two likes."),
    ).toBeVisible();
    await me.page.goto("/discover");
    await expect(
      button(me.page, "Pass rider").or(button(me.page, "Look again")),
    ).toBeVisible();
    await expect(me.page.getByLabel(other, { exact: true })).toHaveCount(0);
  }
});
test("no network: account mode stays, no demo riders, retry works", async ({
  browser,
}) => {
  const ada = await signUp(browser, "Ada");
  await fillProfile(ada);
  await saveProfile(ada);
  await ada.page.route("http://127.0.0.1:54321/**", (route) => route.abort());
  await ada.page.reload();
  await expect(ada.page.getByText("Can't reach the server.")).toBeVisible();
  await expect(ada.page.getByText("FICTIONAL DEMO · 18+")).toHaveCount(0);
  expect(
    await ada.page.evaluate(
      () => JSON.parse(localStorage.getItem("snowmate:mode:v1")!).state.mode,
    ),
  ).toBe("account");
  await ada.page.unroute("http://127.0.0.1:54321/**");
  await button(ada.page, "Try again").click();
  await expect(ada.page.getByRole("tab", { name: "Dating" })).toBeVisible();
  // Only the button changes the mode.
  await ada.page.goto("/account/sign-in");
  await button(ada.page, "Switch to demo mode").click();
  await expect(
    ada.page.getByText("FICTIONAL DEMO · 18+").first(),
  ).toBeVisible();
});
test("a failed swipe comes back instead of being lost", async ({ browser }) => {
  const [ada, bo] = await Promise.all([
    signUp(browser, "Ada"),
    signUp(browser, "Bo"),
  ]);
  await Promise.all([fillProfile(ada), fillProfile(bo)]);
  await saveProfile(bo);
  await saveProfile(ada);
  await find(ada.page, "Bo");
  await ada.page.route("**/rpc/record_swipe", (route) => route.abort());
  await button(ada.page, "Like rider").click();
  await expect(ada.page.getByText("Can't reach the server.")).toBeVisible();
  await expect(ada.page.getByLabel("Bo", { exact: true })).toBeVisible();
  // Undo works on a saved swipe.
  await ada.page.unroute("**/rpc/record_swipe");
  await button(ada.page, "Pass rider").click();
  await expect(ada.page.getByLabel("Bo", { exact: true })).toHaveCount(0);
  await button(ada.page, "Undo last swipe").click();
  await expect(ada.page.getByLabel("Bo", { exact: true })).toBeVisible();
});
test("under 18 is refused by the app and by the server", async ({
  browser,
}) => {
  const kid = await signUp(browser, "Kid"),
    year = new Date().getFullYear() - 17;
  await fillProfile(kid, `${year}-01-01`);
  await expect(
    kid.page.getByText("Meeting riders is for people aged 18 or older."),
  ).toBeVisible();
  await expect(button(kid.page, "Save profile")).toBeDisabled();
  const db = admin(),
    { data } = await db.auth.admin.listUsers({ perPage: 1000 }),
    id = data.users.find((u) => u.email === kid.email)!.id;
  await db.from("profiles").insert({ id, display_name: "Kid" });
  const { error } = await db
    .from("rider_private")
    .insert({ user_id: id, birth_date: `${year}-01-01` });
  expect(error?.message).toBe("adult_required");
});
test("dating is opt-in, private and can be deleted", async ({ browser }) => {
  const [ada, bo] = await Promise.all([
    signUp(browser, "Ada"),
    signUp(browser, "Bo"),
  ]);
  await Promise.all([fillProfile(ada), fillProfile(bo)]);
  await Promise.all([saveProfile(ada), saveProfile(bo)]);
  const optIn = async (page: typeof ada.page, me: string, wanted: string) => {
    await page.getByRole("tab", { name: "Dating" }).click();
    await expect(page.getByText("Dating is off.")).toBeVisible();
    await button(page, "Look at dating settings").click();
    await expect(button(page, "Turn dating on")).toHaveCount(0);
    await page.getByRole("switch", { name: "I agree to this use" }).click();
    await button(page, me).click();
    await button(page, wanted).click();
    await button(page, "Turn dating on").click();
    await expect(page.getByRole("tab", { name: "Dating" })).toBeVisible();
  };
  await optIn(ada.page, "Woman", "Men");
  await optIn(bo.page, "Man", "Women");
  await find(bo.page, "Ada");
  await expect(bo.page.getByText("Woman", { exact: true })).toHaveCount(0);
  await ada.page.goto("/account/dating");
  await button(ada.page, "Turn off and delete").click();
  await expect(ada.page.getByText("Off unless you turn it on")).toBeVisible();
  await bo.page.reload();
  await bo.page.getByRole("tab", { name: "Dating" }).click();
  await expect(
    bo.page.getByText("You have seen everyone for now."),
  ).toBeVisible();
  const { data } = await admin().from("dating_profiles").select("gender");
  expect(data?.filter((d) => d.gender === "woman")).toEqual([]);
});
test("personalization can be turned off and history cleared", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    signUp(browser, "Ada"),
    signUp(browser, "Bo"),
  ]);
  await Promise.all([fillProfile(ada), fillProfile(bo)]);
  await saveProfile(bo);
  await saveProfile(ada);
  await find(ada.page, "Bo");
  await button(ada.page, "Pass rider").click();
  await button(ada.page, "Recommendation settings").click();
  await ada.page.getByRole("switch", { name: "Personalized order" }).click();
  await expect(
    ada.page.getByRole("switch", { name: "Personalized order" }),
  ).not.toBeChecked();
  await button(ada.page, "Clear history").click();
  await expect(button(ada.page, "History cleared")).toBeVisible();
  await ada.page.goto("/discover");
  await find(ada.page, "Bo");
  await expect(
    ada.page.getByText("Shown at random: personalization is off"),
  ).toBeVisible();
  await expect(ada.page.getByText("You both ride Stowe Mountain")).toHaveCount(
    0,
  );
});
test("an uploaded photo loses its GPS position", async ({ browser }) => {
  const ada = await signUp(browser, "Ada");
  await fillProfile(ada);
  await saveProfile(ada);
  await ada.page.goto("/account/setup");
  // A small JPEG with an EXIF block that holds a readable marker in place of a position.
  const jpeg = Buffer.from(
    await ada.page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
      return canvas.toDataURL("image/jpeg").split(",")[1];
    }),
    "base64",
  );
  const exif = Buffer.from("Exif\0\0GPS 44.5303 -72.7814"),
    head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  const photo = Buffer.concat([
    jpeg.subarray(0, 2),
    head,
    exif,
    jpeg.subarray(2),
  ]);
  const chooser = ada.page.waitForEvent("filechooser");
  await button(ada.page, "Add a photo").click();
  await (
    await chooser
  ).setFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(button(ada.page, "Change photo")).toBeVisible();
  const db = admin(),
    { data } = await db
      .from("profiles")
      .select("photo_path")
      .not("photo_path", "is", null);
  const file = await db.storage
    .from("rider-photos")
    .download(data![0].photo_path);
  const stored = Buffer.from(await file.data!.arrayBuffer());
  expect(photo.includes("44.5303")).toBe(true);
  expect(stored.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  expect(stored.includes("Exif") || stored.includes("44.5303")).toBe(false);
});
test("animation: drag hint, no waiting, match moment within 2 seconds", async ({
  browser,
}) => {
  const riders = await Promise.all([
    signUp(browser, "Ada", { motion: true }),
    signUp(browser, "Bo"),
    signUp(browser, "Cy"),
  ]);
  const [ada, bo, cy] = riders;
  await Promise.all(riders.map((r) => fillProfile(r)));
  await saveProfile(ada);
  await Promise.all([saveProfile(bo), saveProfile(cy)]);
  for (const r of [bo, cy]) {
    await find(r.page, "Ada");
    const saved = r.page.waitForResponse("**/rpc/record_swipe");
    await button(r.page, "Like rider").click();
    await saved;
  }
  await ada.page.reload();
  await expect(button(ada.page, "Like rider")).toBeVisible();
  const card = ada.page.getByLabel(/^(Bo|Cy)$/).first();
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!,
    y = box.y + 120;
  // A short drag tilts the card and shows the hint, then springs back.
  await ada.page.mouse.move(box.x + 100, y);
  await ada.page.mouse.down();
  await ada.page.mouse.move(box.x + 170, y, { steps: 6 });
  await expect
    .poll(() => card.evaluate((el) => getComputedStyle(el).transform))
    .toMatch(/matrix\(0\.99/);
  await ada.page.mouse.up();
  await expect
    .poll(() => card.evaluate((el) => el.getBoundingClientRect().x))
    .toBeCloseTo(box.x, 0);
  // A long drag likes the rider. The match page can be used at once.
  await ada.page.mouse.move(box.x + 100, y);
  await ada.page.mouse.down();
  await ada.page.mouse.move(box.x + 260, y, { steps: 6 });
  await ada.page.mouse.up();
  await expect(ada.page.getByText("You both said yes.")).toBeVisible();
  const moment = button(ada.page, "Skip animation"),
    look = () => moment.evaluate((el) => el.innerHTML),
    start = Date.now();
  const first = await look();
  await ada.page.waitForTimeout(Math.max(0, 2000 - (Date.now() - start)));
  const settled = await look();
  expect(settled).not.toBe(first);
  await ada.page.waitForTimeout(300);
  expect(await look()).toBe(settled);
  for (const name of ["Ada", /^(Bo|Cy)$/])
    expect(
      await moment
        .getByLabel(name, { exact: true })
        .evaluate((el) => getComputedStyle(el.parentElement!).opacity),
    ).toBe("1");
  await button(ada.page, "Keep exploring").click();
  // Liking the next rider needs no wait; the button on the match page works in its first moment.
  await button(ada.page, "Like rider").click();
  await button(ada.page, "Say hello").click({ timeout: 1500 });
  await expect(ada.page.getByLabel("Message", { exact: true })).toBeVisible();
});
