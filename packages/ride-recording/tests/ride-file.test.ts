import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { DEMO_DAY } from "../../ride-track/src/synthetic";
import { writeSyntheticDay } from "../src/synthetic";
const root = resolve(import.meta.dirname, "../../..");
/** Exactly what the guides tell a tester to type. */
function rideFile(path?: string, cwd = root) {
  const r = spawnSync("pnpm", ["ride-file", ...(path ? [path] : [])], {
    cwd,
    encoding: "utf8",
    // Set by the pnpm that runs this test. A terminal has none.
    env: { ...process.env, INIT_CWD: undefined },
  });
  return { ...r, all: r.stdout + r.stderr };
}
test("pnpm ride-file reads files outside the project", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "snowmate ride 滑雪 "));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const parts: Uint8Array[] = [];
  writeSyntheticDay(DEMO_DAY.slice(0, 12), 3, (b) => parts.push(b), [
    [1180, 1330],
  ]);
  const bytes = Buffer.concat(parts),
    write = (name: string, data: Uint8Array) => {
      const file = join(folder, name);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, data);
      return file;
    };
  const plain = write("ride.snowride", bytes),
    chinese = write("我的 记录/一月 五日 (1).snowride", bytes);
  await t.test("a path with spaces and Chinese", () => {
    for (const file of [plain, chinese]) {
      const r = rideFile(file);
      assert.equal(r.status, 0, r.all);
      assert.match(r.stdout, /来源 synthetic.*时长 49\.0 分钟/);
      assert.match(r.stdout, /正常停止，损坏 0 字节，缺少 0 块/);
      assert.match(r.stdout, /acceleration/);
      assert.match(r.stdout, /完全没有记录：第 19\.\d 到 22\.\d 分钟/);
      assert.match(r.stdout, /\d 趟，\d 次缆车/);
      assert.doesNotMatch(r.stdout, /开头有损坏/);
      // It shows no places.
      assert.doesNotMatch(r.stdout, /-?150\.\d|45\.\d{3}/);
    }
  });
  await t.test("a path relative to the folder of the terminal", () => {
    const r = rideFile("engineering/PHONE_INSTALL.md", join(root, "docs"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /没有可读的记录/);
  });
  await t.test("a damaged beginning is said and does not stop it", () => {
    // One start only: a second one, after a restart, would tell the origin.
    const once: Uint8Array[] = [];
    writeSyntheticDay(DEMO_DAY.slice(0, 4), 3, (b) => once.push(b));
    const damaged = Buffer.concat(once);
    damaged[30]! ^= 1;
    const r = rideFile(write("damaged.snowride", damaged));
    assert.equal(r.status, 0, r.all);
    assert.match(r.stdout, /来源 real_unverified，设备未知/);
    assert.match(r.stdout, /文件开头有损坏/);
  });
  await t.test("mistakes are explained and fail", () => {
    for (const [path, reason] of [
      [undefined, /请写上文件路径/],
      [join(folder, "没有.snowride"), /找不到这个文件/],
      [write("text.snowride", Buffer.from("text")), /没有可读的记录/],
    ] as const) {
      const r = rideFile(path);
      assert.equal(r.status, 1);
      assert.match(r.stderr, reason);
      assert.doesNotMatch(r.stderr, /\n\s+at /);
    }
  });
  assert.deepEqual(readFileSync(plain), bytes, "the file is only read");
});
