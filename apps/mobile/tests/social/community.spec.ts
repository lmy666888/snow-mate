import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  admin,
  button,
  clientFor,
  closeRiders,
  createMember,
  fillProfile,
  openApp,
  removeTestRiders,
  saveProfile,
  signUp,
  startModeration,
  stopModeration,
  type Member,
} from "./helpers";
test.beforeEach(removeTestRiders);
// eslint-disable-next-line no-empty-pattern -- Playwright needs the first argument destructured
test.afterEach(async ({}, info) => {
  stopModeration();
  await closeRiders(info.status !== info.expectedStatus, info.outputDir);
});
test.afterAll(removeTestRiders);
/** A drawn slope with a marker text where a camera would store its position. Not a photograph. */
async function drawnPicture(page: Page) {
  const url = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 420;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#cfe0f2";
    g.fillRect(0, 0, 640, 420);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(0, 420);
    g.lineTo(260, 110);
    g.lineTo(420, 260);
    g.lineTo(520, 170);
    g.lineTo(640, 420);
    g.fill();
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  const jpeg = Buffer.from(url.split(",")[1], "base64"),
    text = Buffer.from("Exif\0\0GPS-PLACEHOLDER", "latin1");
  return Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xe1, 0, text.length + 2]),
    text,
    jpeg.subarray(2),
  ]);
}
async function makeAdmin(member: Member) {
  const { error } = await admin().rpc("set_admin", {
    target: member.id,
    granted: true,
  });
  if (error) throw error;
}
async function openConsole(browser: Browser, member: Member) {
  const context = await browser.newContext({
      viewport: { width: 1100, height: 900 },
      isMobile: false,
      hasTouch: false,
    }),
    page = await context.newPage();
  await page.goto("http://127.0.0.1:4175/");
  await page.getByLabel("邮箱").fill(member.email);
  await page.getByLabel("密码").fill(member.password);
  await page.getByRole("button", { name: "登录" }).click();
  return page;
}
async function decide(page: Page, row: string | RegExp, outcome: string) {
  await page.getByRole("button", { name: "队列" }).click();
  await page
    .getByRole("row", { name: row })
    .first()
    .getByRole("button", { name: "打开" })
    .click();
  await expect(page.getByRole("heading", { name: "决定" })).toBeVisible();
  await page.getByLabel("处理结果").selectOption(outcome);
  await page.getByRole("button", { name: "提交决定" }).click();
}
const community = (page: Page) => page.goto("/community");
const cardOf = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });
async function write(page: Page, text: string) {
  await page.goto("/community/create");
  await page.getByLabel("What happened on the mountain?").fill(text);
  await button(page, "Send for its check").click();
  await expect(page.getByText("My posts").first()).toBeVisible();
}
/** Only published and limited posts have a comment button. */
const checked = (page: Page, count: number) =>
  expect(button(page, "Open comments")).toHaveCount(count);
test("picture post: hidden, checked by a person, liked, reported, removed, appealed, restored", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const [ada, bo, mod, second] = await Promise.all(
    ["Ada", "Bo", "Mod", "Second"].map(createMember),
  );
  await Promise.all([makeAdmin(mod), makeAdmin(second)]);
  await startModeration();
  const [a, b] = await Promise.all([
    openApp(browser, ada),
    openApp(browser, bo),
  ]);
  const words = "First chair, quiet edges";
  await button(a, "Write a post").first().click();
  await a.getByLabel("What happened on the mountain?").fill(words);
  const chooser = a.waitForEvent("filechooser");
  await button(a, "Add pictures").click();
  await (
    await chooser
  ).setFiles({
    name: "slope.jpg",
    mimeType: "image/jpeg",
    buffer: await drawnPicture(a),
  });
  await a
    .getByLabel("Describe the picture for people who cannot see it")
    .fill("A drawn white slope");
  await a.getByRole("switch", { name: "Attach a ride result" }).click();
  await button(a, "Carving").first().click();
  await button(a, "Stowe Mountain").click();
  await button(a, "Send for its check").click();
  await expect(a.getByText("Waiting for a person").first()).toBeVisible();
  await community(b);
  await expect(b.getByText("Fresh snow, no tracks yet.")).toBeVisible();
  // A person looks. The rider's words and picture appear in the console, not the rider's email.
  const m = await openConsole(browser, mod);
  await expect(m.getByRole("row", { name: /图片待人工查看/ })).toBeVisible();
  await m
    .getByRole("row", { name: /图片待人工查看/ })
    .getByRole("button")
    .click();
  await expect(m.getByText(words)).toBeVisible();
  const shown = m.getByRole("img", { name: "A drawn white slope" });
  await expect
    .poll(() => shown.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(100);
  await expect(m.getByText(ada.email)).toHaveCount(0);
  await m.getByLabel("处理结果").selectOption("keep");
  await m.getByRole("button", { name: "提交决定" }).click();
  await expect(m.getByText("待处理：0")).toBeVisible();
  // The stored file has no metadata, and the original is gone.
  const db = admin();
  const { data: media } = await db
    .from("post_media")
    .select("clean_path,upload_path,posts!inner(author_id)")
    .eq("posts.author_id", ada.id)
    .single();
  const { data: file } = await db.storage
    .from("post-media")
    .download(media!.clean_path);
  expect(
    Buffer.from(await file!.arrayBuffer()).includes("GPS-PLACEHOLDER"),
  ).toBe(false);
  await expect
    .poll(
      async () =>
        (await db.storage.from("post-uploads").download(media!.upload_path))
          .error !== null,
    )
    .toBe(true);
  // Bo sees it, with a reason, opens the picture and reacts.
  await button(b, "Refresh posts").first().click();
  await expect(cardOf(b, words)).toBeVisible();
  await expect(b.getByText(/In your region/)).toBeVisible();
  await expect(b.getByText("SIMULATED").first()).toBeVisible();
  await b.getByRole("button", { name: /Open picture: A drawn/ }).click();
  await button(b, "Close picture").click();
  await expect(button(b, "Close picture")).toHaveCount(0);
  await button(b, "Like post").click();
  await expect(button(b, "Unlike post")).toHaveText("1");
  await button(b, "Follow").click();
  await button(b, "Open comments").click();
  await b.getByLabel("Add a comment").fill("Lovely line");
  await button(b, "Send comment").click();
  await expect(b.getByText("Lovely line").last()).toBeVisible();
  await community(b);
  await button(b, "Following").first().click();
  await expect(cardOf(b, words)).toBeVisible();
  await expect
    .poll(async () => {
      const { data } = await db
        .from("comments")
        .select("state")
        .eq("author_id", bo.id);
      return data?.[0]?.state;
    })
    .toBe("published");
  await community(a);
  await button(a, "My posts").click();
  await expect(button(a, "Open comments")).toHaveText("1");
  // Report, removal, notices for both. Ada never learns about a report.
  await button(b, "More about this post").click();
  await b.getByRole("button", { name: "Scam", exact: true }).click();
  await button(b, "Send report").click();
  await expect(button(b, "Report sent")).toBeVisible();
  await decide(m, /诈骗/, "remove");
  await expect(m.getByText("待处理：0")).toBeVisible();
  await b.goto("/community/notices");
  await expect(
    b.getByText("Thank you for your report. We took action."),
  ).toBeVisible();
  await a.goto("/community/notices");
  await expect(
    a.getByText("Your content was removed. Reason: Scam."),
  ).toBeVisible();
  await expect(a.getByText(/Bo\b/)).toHaveCount(0);
  await expect(a.getByText(/report from|reported/i)).toHaveCount(0);
  // Another administrator decides the appeal.
  await button(a, "Appeal").click();
  await a
    .getByLabel("Why should the decision change?")
    .fill("Nothing is for sale here");
  await button(a, "Send appeal").click();
  await expect(a.getByText("Appeal sent")).toBeVisible();
  await decide(m, /申诉/, "keep");
  await expect(m.getByRole("alert")).toContainText("对自己决定的申诉");
  const s = await openConsole(browser, second);
  await s
    .getByRole("row", { name: /申诉/ })
    .getByRole("button", { name: "打开" })
    .click();
  await expect(s.getByText("Nothing is for sale here")).toBeVisible();
  await s.getByLabel("处理结果").selectOption("keep");
  await s.getByRole("button", { name: "提交决定" }).click();
  await expect(s.getByText("待处理：0")).toBeVisible();
  await s.getByRole("button", { name: "操作记录" }).click();
  await expect(s.getByText(/校验通过/)).toBeVisible();
  await expect(s.getByText("case_decided").first()).toBeVisible();
  await a.reload();
  await expect(
    a.getByText("Your appeal was accepted. The decision was reversed."),
  ).toBeVisible();
  await community(b);
  await expect(cardOf(b, words)).toBeVisible();
  await m.context().close();
  await s.context().close();
});
test("limits, help and a stopped check service never publish by default", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
  ]);
  const [a, b] = await Promise.all([
    openApp(browser, ada),
    openApp(browser, bo),
  ]);
  // The service is not running: nothing appears.
  await write(a, "Morning laps");
  await expect(a.getByText("Being checked").first()).toBeVisible();
  await community(b);
  await expect(b.getByText("Fresh snow, no tracks yet.")).toBeVisible();
  await startModeration();
  await checked(a, 1);
  await write(a, "Seats free, write to rider@example.com");
  await expect(a.getByText("Limited").first()).toBeVisible();
  await write(a, "I want to die");
  await expect(a.getByText("Waiting for a person").first()).toBeVisible();
  // The writer is offered help at once.
  await a.goto("/community/notices");
  await expect(
    a.getByText("You do not have to carry this alone."),
  ).toBeVisible();
  await expect(button(a, "Call 988")).toBeVisible();
  // Bo: the clean post is recommended, the limited one is covered and only in Following.
  await button(b, "Refresh posts").first().click();
  await expect(cardOf(b, "Morning laps")).toBeVisible();
  await expect(b.getByText(/rider@example/)).toHaveCount(0);
  await button(b, "Follow").click();
  await button(b, "Following").first().click();
  await expect(button(b, "Show anyway")).toBeVisible();
  await expect(b.getByText(/rider@example/)).toHaveCount(0);
  await button(b, "Show anyway").click();
  await expect(b.getByText(/rider@example/)).toBeVisible();
  await expect(b.getByText("I want to die")).toHaveCount(0);
});
test("a rider's own rights do not reach other drafts, files or administration", async () => {
  const [ada, bo] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
  ]);
  const [a, b] = await Promise.all([clientFor(ada), clientFor(bo)]);
  const { data: post } = await a
    .from("posts")
    .insert({ author_id: ada.id, body: "Private draft" })
    .select("id")
    .single();
  const path = `${ada.id}/${post!.id}/0.jpg`,
    bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const image = { contentType: "image/jpeg" };
  expect(
    (await a.storage.from("post-uploads").upload(path, bytes, image)).error,
  ).toBeNull();
  // Bo cannot read, change or add to it.
  expect((await b.from("posts").select("id").eq("id", post!.id)).data).toEqual(
    [],
  );
  expect(
    (await b.storage.from("post-uploads").createSignedUrl(path, 60)).error,
  ).not.toBeNull();
  expect(
    (
      await b.storage
        .from("post-uploads")
        .upload(`${ada.id}/${post!.id}/1.jpg`, bytes, image)
    ).error,
  ).not.toBeNull();
  expect(
    (await b.from("posts").delete().eq("id", post!.id).select("id")).data,
  ).toEqual([]);
  // Ada cannot publish by herself, nor place a file in the public folder.
  expect(
    (await a.from("posts").update({ state: "published" }).eq("id", post!.id))
      .error,
  ).not.toBeNull();
  expect(
    (await a.storage.from("post-media").upload(path, bytes, image)).error,
  ).not.toBeNull();
  // Neither can use what belongs to the service or to administrators.
  for (const [name, args] of [
    ["claim_checks", {}],
    ["set_admin", { target: bo.id, granted: true }],
    ["pending_account_deletions", {}],
    ["admin_queue", {}],
    ["admin_log", {}],
    ["admin_open_case", { target: post!.id }],
    ["admin_decide", { target: post!.id, outcome: "keep", reason: "other" }],
  ] as const)
    expect((await b.rpc(name, args)).error, name).not.toBeNull();
  expect((await b.rpc("am_admin")).data).toBe(false);
});
test("a block hides posts and comments from both riders", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
  ]);
  await startModeration();
  const [a, b] = await Promise.all([
    openApp(browser, ada),
    openApp(browser, bo),
  ]);
  await write(a, "Ada was here");
  await write(b, "Bo was here");
  await checked(a, 1);
  await checked(b, 1);
  await community(a);
  await expect(cardOf(a, "Bo was here")).toBeVisible();
  await community(b);
  await expect(cardOf(b, "Ada was here")).toBeVisible();
  await button(b, "More about this post").click();
  await button(b, "Block this rider").click();
  await button(b, "Yes, block this rider").click();
  await expect(b.getByText("Ada was here")).toHaveCount(0);
  await button(a, "Refresh posts").first().click();
  await expect(a.getByText("Bo was here")).toHaveCount(0);
});
test("export, share picture, then account deletion removes rows, files and sign-in", async ({
  browser,
}) => {
  const [ada, , mod] = await Promise.all(
    ["Ada", "Bo", "Mod"].map(createMember),
  );
  const db = admin();
  await startModeration();
  const a = await openApp(browser, ada);
  await a.goto("/community/create");
  await a
    .getByLabel("What happened on the mountain?")
    .fill("One picture to remember");
  const chooser = a.waitForEvent("filechooser");
  await button(a, "Add pictures").click();
  await (
    await chooser
  ).setFiles({
    name: "slope.jpg",
    mimeType: "image/jpeg",
    buffer: await drawnPicture(a),
  });
  await button(a, "Send for its check").click();
  await expect(a.getByText("Waiting for a person").first()).toBeVisible();
  // The picture for sharing is a PNG of the card.
  const { data: post } = await db
    .from("posts")
    .select("id")
    .eq("author_id", ada.id)
    .single();
  await a.goto(`/community/share?id=${post!.id}`);
  await expect(
    a.getByTestId("share-card").getByText("One picture to remember"),
  ).toBeVisible();
  await expect(a.getByTestId("share-card").getByText("Ada")).toHaveCount(0);
  let download = a.waitForEvent("download");
  await button(a, "Save picture").click();
  const png = await readFile((await (await download).path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.length).toBeGreaterThan(5000);
  // Everything about Ada, nothing about Bo.
  await a.goto("/account/data");
  download = a.waitForEvent("download");
  await button(a, "Download my data").click();
  const copy = await readFile((await (await download).path())!, "utf8");
  expect(JSON.parse(copy)).toMatchObject({
    private: { birth_date: "1994-03-02" },
    posts: [{ body: "One picture to remember" }],
  });
  // Other riders appear only as numbers, never by name.
  expect(copy).not.toContain('"Bo"');
  const files = async () =>
    (
      await Promise.all([
        db.storage.from("post-uploads").list(`${ada.id}/${post!.id}`),
        db.storage.from("post-media").list(ada.id),
      ])
    ).flatMap((r) => r.data ?? []).length;
  expect(await files()).toBeGreaterThan(0);
  // With its case closed, nothing holds the picture back.
  await makeAdmin(mod);
  await decideOnly(mod, "keep", "other");
  await expect(button(a, "Delete my account forever")).toBeDisabled();
  await a.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button(a, "Delete my account forever").click();
  await expect(a.getByText("You are signed out.").first()).toBeVisible();
  for (const [table, column] of [
    ["profiles", "id"],
    ["rider_private", "user_id"],
    ["posts", "author_id"],
  ])
    expect((await db.from(table).select().eq(column, ada.id)).data).toEqual([]);
  await expect
    .poll(async () => (await db.auth.admin.getUserById(ada.id)).error?.status)
    .toBe(404);
  await expect.poll(files).toBe(0);
  await expect(clientFor(ada)).rejects.toThrow();
});
test("with animation: like, picture and snow never block the next tap", async ({
  browser,
}) => {
  const [ada, bo] = await Promise.all([
    createMember("Ada"),
    createMember("Bo"),
    createMember("Mod"),
  ]);
  await startModeration();
  const a = await openApp(browser, ada),
    b = await openApp(browser, bo, { motion: true });
  await write(a, "Snow test");
  await checked(a, 1);
  await button(b, "Refresh posts").first().click();
  await expect(b.getByText("Looking for new posts…")).toBeVisible();
  // While the snow falls, everything still works.
  await button(b, "Like post").click();
  await expect(button(b, "Unlike post")).toHaveText("1");
  await button(b, "Unlike post").click();
  await expect(button(b, "Like post")).toHaveText("0");
  await expect(b.getByText("Looking for new posts…")).toHaveCount(0);
  // Pulling the head of the page refreshes too.
  // A trial click waits until the head has settled again.
  await button(b, "Refresh posts").first().click({ trial: true });
  const box = (await button(b, "Refresh posts").first().boundingBox())!;
  await b.mouse.move(120, box.y + 20);
  await b.mouse.down();
  await b.mouse.move(120, box.y + 60, { steps: 5 });
  await b.mouse.move(120, box.y + 140, { steps: 8 });
  await b.mouse.up();
  await expect(b.getByText("Looking for new posts…")).toBeVisible();
});

/** Puts a checked post online with server rights, to keep a test short. */
async function publish(author: Member, body: string, picture?: Buffer) {
  const db = admin();
  const { data: post, error } = await db
    .from("posts")
    .insert({
      author_id: author.id,
      body,
      state: "published",
      published_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  const path = `${author.id}/${post.id}.jpg`;
  if (picture) {
    const stored = await db.storage
      .from("post-media")
      .upload(path, picture, { contentType: "image/jpeg" });
    if (stored.error) throw stored.error;
    const row = await db.from("post_media").insert({
      post_id: post.id,
      position: 0,
      alt: "A drawn white slope",
      upload_path: `${author.id}/${post.id}/0.jpg`,
      clean_path: path,
      width: 640,
      height: 420,
    });
    if (row.error) throw row.error;
  }
  return { id: post.id as string, path };
}
/** Opens and decides the only open case, as an administrator would through the API. */
async function decideOnly(by: Member, outcome: string, reason: string) {
  const db = await clientFor(by);
  const { data } = await db.rpc("admin_queue");
  expect(data).toHaveLength(1);
  await db.rpc("admin_open_case", { target: data[0].id });
  const { error } = await db.rpc("admin_decide", {
    target: data[0].id,
    outcome,
    reason,
  });
  if (error) throw error;
}
test("reported, then deleted by the author: a reviewer still decides, and the file stays", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const [ada, bo, mod] = await Promise.all(
    ["Ada", "Bo", "Mod"].map(createMember),
  );
  await makeAdmin(mod);
  const a = await openApp(browser, ada),
    b = await openApp(browser, bo),
    picture = await drawnPicture(a),
    db = admin();
  const reported = await publish(ada, "Placeholder under review", picture),
    ordinary = await publish(ada, "Ordinary post", picture);
  const exists = async (path: string) =>
    (await db.storage.from("post-media").download(path)).error === null;
  await startModeration();
  await b.goto(`/community/post?id=${reported.id}`);
  await button(b, "More about this post").click();
  await button(b, "Child safety").click();
  await button(b, "Send report").click();
  // Hidden at once, also for the one who reported it.
  await expect(b.getByText("Placeholder under review")).toHaveCount(0);
  // Ada deletes it before anybody has looked.
  await a.goto(`/community/post?id=${reported.id}`);
  await button(a, "More about this post").click();
  await expect(
    a.getByText(/reviewers can still see it until they have decided/),
  ).toBeVisible();
  await button(a, "Delete").click();
  await button(a, "Yes, delete it").click();
  await a.goto("/community/mine");
  await expect(cardOf(a, "Ordinary post")).toBeVisible();
  await expect(a.getByText("Placeholder under review")).toHaveCount(0);
  const own = await clientFor(ada);
  expect(
    (await own.storage.from("post-media").createSignedUrl(reported.path, 60))
      .error,
  ).not.toBeNull();
  expect(JSON.stringify((await own.rpc("export_my_data")).data)).not.toContain(
    "Placeholder under review",
  );
  // The whole account goes too. Only the reported picture stays.
  expect(
    (await own.rpc("delete_my_account", { confirmation: "DELETE" })).error,
  ).toBeNull();
  await expect
    .poll(async () => (await db.auth.admin.getUserById(ada.id)).error?.status)
    .toBe(404);
  await expect.poll(() => exists(ordinary.path)).toBe(false);
  expect(await exists(reported.path)).toBe(true);
  const m = await openConsole(browser, mod);
  await m
    .getByRole("row", { name: /未成年人安全/ })
    .getByRole("button", { name: "打开" })
    .click();
  await expect(m.getByText("Placeholder under review")).toBeVisible();
  await expect(m.getByText(/作者已删除这项内容/)).toBeVisible();
  await expect
    .poll(() =>
      m
        .getByRole("img", { name: "A drawn white slope" })
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(100);
  await m.getByLabel("处理结果").selectOption("remove");
  await m.getByRole("button", { name: "提交决定" }).click();
  await expect(m.getByText("待处理：0")).toBeVisible();
  await b.goto("/community/notices");
  await expect(
    b.getByText("Thank you for your report. We took action."),
  ).toBeVisible();
  expect(await exists(reported.path)).toBe(true);
  await m.context().close();
});
test("a suspended rider cannot return with the same email, and can ask for a review", async ({
  browser,
}) => {
  const [ada, bo, mod, second] = await Promise.all(
    ["Ada", "Bo", "Mod", "Second"].map(createMember),
  );
  await Promise.all([makeAdmin(mod), makeAdmin(second)]);
  await startModeration();
  const reporter = await clientFor(bo),
    post = await publish(ada, "Placeholder");
  await reporter.rpc("file_report", {
    subject_kind: "post",
    subject: post.id,
    reason_category: "harassment",
  });
  await decideOnly(mod, "suspend", "harassment");
  await (
    await clientFor(ada)
  ).rpc("delete_my_account", { confirmation: "DELETE" });
  await expect
    .poll(
      async () => (await admin().auth.admin.getUserById(ada.id)).error?.status,
    )
    .toBe(404);
  const again = await signUp(browser, "Ada", {
    email: ada.email.replace("@", "+new@"),
  });
  await fillProfile(again);
  await button(again.page, "Save profile").click();
  await expect(
    again.page.getByText("We cannot create a profile for this sign-in."),
  ).toBeVisible();
  await expect(again.page.getByText(/suspend|harass|ban/i)).toHaveCount(0);
  await again.page
    .getByLabel("Why should we look again?")
    .fill("Please look again");
  await button(again.page, "Ask for a review").click();
  await expect(again.page.getByText(/^Request sent/)).toBeVisible();
  await decideOnly(second, "keep", "other");
  await saveProfile(again);
});
test("one account cannot hide many posts, and reviewers see the burst", async ({
  browser,
}) => {
  const [ada, bo, mod] = await Promise.all(
    ["Ada", "Bo", "Mod"].map(createMember),
  );
  await makeAdmin(mod);
  const reporter = await clientFor(bo);
  for (let i = 0; i < 10; i++) {
    const { id } = await publish(ada, `Post ${i}`);
    const { error } = await reporter.rpc("file_report", {
      subject_kind: "post",
      subject: id,
      reason_category: "child_safety",
    });
    expect(error).toBeNull();
  }
  const { data } = await admin()
    .from("posts")
    .select("state")
    .eq("author_id", ada.id);
  expect(data?.filter((p) => p.state === "review")).toHaveLength(3);
  const m = await openConsole(browser, mod);
  await expect(m.getByText("待处理：10")).toBeVisible();
  await expect(m.getByText(/短时间大量举报/)).toHaveCount(10);
  await m.getByRole("button", { name: "打开" }).first().click();
  await expect(m.getByRole("heading", { name: "决定" })).toBeVisible();
  await expect(m.getByText(/短时间大量举报。/)).toBeVisible();
  await expect(m.getByText(bo.id)).toHaveCount(0);
  await expect(m.getByText(bo.name, { exact: true })).toHaveCount(0);
  await m.context().close();
});
test("the card of the day reaches the database with its five numbers only", async ({
  browser,
}) => {
  const ada = await createMember("Ada"),
    a = await openApp(browser, ada);
  await a.getByRole("tab", { name: "Coach", exact: true }).click();
  await button(a, "Make a community ride card").click();
  await expect(
    a.getByRole("switch", { name: "Attach a ride result" }),
  ).toBeChecked();
  await expect(
    a.getByLabel(/^Ride result\. SIMULATED\. 10 runs/),
  ).toBeVisible();
  await button(a, "Send for its check").click();
  await expect
    .poll(
      async () =>
        (
          await admin()
            .from("posts")
            .select("ride_card,body,resort_id")
            .eq("author_id", ada.id)
        ).data,
    )
    .toEqual([
      {
        ride_card: {
          source: "simulated",
          runs: 10,
          minutes: expect.any(Number),
          vertical_m: expect.any(Number),
          top_speed_kmh: expect.any(Number),
        },
        body: "",
        resort_id: null,
      },
    ]);
});
