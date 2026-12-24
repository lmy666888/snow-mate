import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CIRCLES,
  REPORT_CATEGORIES,
  SAMPLE_RIDE,
  STATE_HELP,
  STATE_LABEL,
  TAGS,
  canAppeal,
  helpLine,
  noticeText,
  openSuspension,
  postReason,
  shareText,
  type Notice,
} from "../src/features/community/model";
import { inOrder } from "../src/features/community/inOrder";
import { en, zh } from "../src/i18n/resources";
const sql = readFileSync(
  "supabase/migrations/202612230002_community.sql",
  "utf8",
);
const text = (key: string, values: Record<string, string> = {}) => {
  assert.ok(key in en && key in zh, `no translation: ${key}`);
  return Object.entries(values).reduce(
    (s, [k, v]) => s.replace(`{{${k}}}`, v),
    key,
  );
};
const notice = (patch: Partial<Notice>): Notice => ({
  id: "1",
  type: "decision",
  kind: "post",
  subject_id: "2",
  case_id: "3",
  category: "scam",
  decision: "remove",
  created_at: "",
  read_at: null,
  ...patch,
});
test("circles, tags and report categories match the database", () => {
  for (const key of [...Object.keys(CIRCLES), ...Object.keys(TAGS)])
    assert.ok(sql.includes(`'${key}'`), key);
  const allowed = /category in \(([^)]+)\)/.exec(sql)![1];
  assert.deepEqual(
    allowed.replaceAll("'", "").split(",").sort(),
    Object.keys(REPORT_CATEGORIES).sort(),
  );
});
test("a shared picture gets no place, date or name", () => {
  const post = {
    body: "Good day",
    ride_card: SAMPLE_RIDE,
    resort: "Stowe Mountain",
    region_code: "US-VT",
    author_name: "Ada",
    published_at: "2026-12-23",
  };
  const shared = JSON.stringify(shareText(post));
  for (const hidden of ["Stowe", "US-VT", "Ada", "2026"])
    assert.ok(!shared.includes(hidden), hidden);
  assert.equal(
    [...shareText({ body: "雪".repeat(400), ride_card: null }).body].length,
    220,
  );
});
test("help lines depend on the country only", () => {
  assert.equal(helpLine("US-VT")?.number, "988");
  assert.equal(helpLine("CA-QC")?.number, "988");
  assert.equal(helpLine("CN-HE")?.number, "12356");
  assert.equal(helpLine(null), null);
});
test("no notice about own content mentions a report", () => {
  for (const type of ["decision", "appeal_result", "help"] as const)
    for (const decision of ["keep", "limit", "remove", "suspend"])
      assert.doesNotMatch(
        noticeText(notice({ type, decision }), text),
        /report/i,
      );
  for (const decision of ["action", "no_action"])
    assert.match(
      noticeText(notice({ type: "report_result", decision }), text),
      /Thank you for your report/,
    );
});
test("only a decision against the author can be appealed", () => {
  assert.ok(canAppeal(notice({})));
  assert.ok(canAppeal(notice({ decision: "suspend", kind: "rider" })));
  assert.ok(!canAppeal(notice({ decision: "keep" })));
  assert.ok(!canAppeal(notice({ type: "appeal_result" })));
  assert.ok(!canAppeal(notice({ kind: "message" })));
});
test("every label and reason is translated", () => {
  for (const label of [
    ...Object.values(CIRCLES).flatMap((v) => [v.name, v.about]),
    ...Object.values(TAGS),
    ...Object.values(REPORT_CATEGORIES),
    ...Object.values(STATE_LABEL),
    ...Object.values(STATE_HELP),
  ])
    text(label);
  for (const code of [
    "following",
    "region",
    "new_author",
    "latest",
    "not_personalized",
    "recent",
  ])
    postReason({ code }, text);
  postReason({ code: "circle", value: "park" }, text);
  postReason({ code: "resort", value: "Yabuli" }, text);
});
test("a suspension ends only with an appeal about the same thing", () => {
  const at = (created_at: string, patch: Partial<Notice>) =>
      notice({ kind: "post", subject_id: "p1", created_at, ...patch }),
    suspended = at("2026-12-01", { type: "decision", decision: "suspend" }),
    appeal = (patch: Partial<Notice>) =>
      at("2026-12-02", { type: "appeal_result", decision: "keep", ...patch });
  assert.equal(openSuspension([]), null);
  assert.equal(openSuspension([at("2026-12-01", { decision: "limit" })]), null);
  assert.equal(openSuspension([suspended]), suspended);
  assert.equal(openSuspension([appeal({}), suspended]), null);
  for (const other of [{ subject_id: "p2" }, { decision: "suspend" }])
    assert.equal(openSuspension([appeal(other), suspended]), suspended);
  const again = { ...suspended, created_at: "2026-12-03" };
  assert.equal(openSuspension([again, appeal({}), suspended]), again);
});
test("quick taps run one after another, also after a failure", async () => {
  const log: string[] = [];
  const slow = (name: string, ms: number, fail = false) =>
    inOrder("post", async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      log.push(name);
      if (fail) throw new Error(name);
      return name;
    });
  const all = await Promise.allSettled([
    slow("like", 30, true),
    slow("unlike", 1),
    inOrder("other", async () => log.push("other post")),
  ]);
  assert.deepEqual(log, ["other post", "like", "unlike"]);
  assert.deepEqual(
    all.map((r) => r.status),
    ["rejected", "fulfilled", "fulfilled"],
  );
});
