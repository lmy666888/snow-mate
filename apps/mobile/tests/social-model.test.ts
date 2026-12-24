import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isLocalAddress, reachableAddress } from "../src/backend/address";
import {
  REGIONS,
  birthDateProblem,
  isOffline,
  nextDays,
  profileProblems,
  readBirthDate,
  reasonText,
} from "../src/features/matching/model";
import { en, zh } from "../src/i18n/resources";
test("only this computer and private networks are accepted as a server", () => {
  for (const ok of [
    "http://127.0.0.1:54321",
    "http://localhost:54321",
    "http://192.168.1.20:54321",
    "http://10.0.0.5:54321",
    "http://172.16.0.1",
  ])
    assert.equal(isLocalAddress(ok), true, ok);
  for (const bad of [
    "https://abc.supabase.co",
    "http://8.8.8.8",
    "http://172.32.0.1",
    "http://127.0.0.1.example.com",
    "http://localhost.example.com",
    "http://localhost@example.com",
    "ftp://127.0.0.1",
    "",
  ])
    assert.equal(isLocalAddress(bad), false, bad);
});
test("a phone uses the computer that serves the app", () => {
  assert.equal(
    reachableAddress("http://127.0.0.1:54321", "192.168.1.20:8081"),
    "http://192.168.1.20:54321",
  );
  assert.equal(
    reachableAddress("http://127.0.0.1:54321"),
    "http://127.0.0.1:54321",
  );
});
test("birth dates: 18 today is accepted, tomorrow is not, impossible days are refused", () => {
  const today = new Date(2026, 11, 23);
  assert.equal(birthDateProblem("2008-12-23", today), null);
  assert.equal(birthDateProblem("2008-12-24", today), "minor");
  for (const bad of ["2001-02-30", "2001-2-3", "1900-01-01", ""])
    assert.equal(birthDateProblem(bad, today), "invalid", bad);
});
test("year-first dates are read in the usual ways of writing them", () => {
  for (const text of ["1996-05-04", "1996-5-4", " 1996/05/04 ", "19960504"])
    assert.equal(readBirthDate(text), "1996-05-04", text);
  // Day or month first is ambiguous, so it is never guessed.
  for (const text of ["5/4/1996", "1996-5", "199654", ""])
    assert.equal(readBirthDate(text), text);
});
test("a profile that cannot be saved always says why, in both languages", () => {
  const today = new Date(2026, 11, 24),
    good = { name: "Ada", bio: "", birth: "1996-5-4" },
    why = (patch: Partial<typeof good>) =>
      profileProblems({ ...good, ...patch }, today);
  assert.deepEqual(why({}), []);
  assert.deepEqual(why({ name: "🏂".repeat(60) }), []);
  for (const patch of [
    { name: "" },
    { name: "   " },
    { name: "x".repeat(61) },
    { birth: "" },
    { birth: "1996-02-30" },
    { birth: "5/4/1996" },
    { birth: "2010-01-01" },
    { bio: "x".repeat(501) },
  ]) {
    const [reason, ...more] = why(patch);
    assert.ok(reason && !more.length, JSON.stringify(patch));
    assert.ok(reason in en && reason in zh, reason);
  }
  assert.equal(why({ name: "", birth: "" }).length, 2);
});
test("days follow the local calendar", () => {
  assert.deepEqual(nextDays(3, new Date(2026, 11, 31, 23, 30)), [
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
});
test("regions equal the database catalog and are translated", () => {
  const sql = readFileSync(
    "supabase/migrations/202612230001_social.sql",
    "utf8",
  );
  const rows = [
    ...sql.matchAll(/\('([A-Z]{2}-[A-Z]{2})','([^']+)','[A-Z]{2}'\)/g),
  ];
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r[1], r[2]])), REGIONS);
  for (const name of Object.values(REGIONS)) assert.notEqual(zh[name], name);
});
test("every reason that the database can give is explained in both languages", () => {
  const sql = readFileSync(
    "supabase/migrations/202612230001_social.sql",
    "utf8",
  );
  const codes = new Set(
    [...sql.matchAll(/"code":"(\w+)"|'code','(\w+)'/g)].map(
      (m) => m[1] ?? m[2],
    ),
  );
  assert.equal(codes.size, 10);
  const used: string[] = [];
  const t = (key: string) => (used.push(key), key);
  const fallback = reasonText({ code: "?" }, t);
  for (const code of codes)
    if (code !== "same_country")
      assert.notEqual(reasonText({ code, value: "en" }, t), fallback, code);
  for (const key of used.filter((k) => k !== "en")) {
    assert.ok(key in en, key);
    assert.notEqual(zh[key], key);
  }
});
test("network trouble is told apart from a refusal", () => {
  assert.equal(isOffline(new TypeError("Failed to fetch")), true);
  assert.equal(isOffline(new TypeError("Network request failed")), true);
  assert.equal(isOffline(new Error("Rider unavailable")), false);
});
