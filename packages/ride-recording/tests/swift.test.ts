/** The Swift code of the app writes, this package reads. Needs a Mac; the CI job
 * `ios` runs it. Elsewhere it is skipped, unless REQUIRE_SWIFT is set. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { read } from "./build";
const skip = process.platform !== "darwin" && !process.env.REQUIRE_SWIFT,
  folder = mkdtempSync(path(tmpdir(), "snowmate-swift-")),
  program = path(folder, "write"),
  module = fileURLToPath(
    new URL("../../../apps/mobile/modules/ride-recorder/", import.meta.url),
  );
before(() => {
  if (!skip)
    execFileSync("swiftc", [
      ..."-O -swift-version 5 -o".split(" "),
      program,
      path(module, "ios/RideFile.swift"),
      path(module, "tests/file/main.swift"),
    ]);
});
after(() => rmSync(folder, { recursive: true, force: true }));
const load = (name: string) =>
  Uint8Array.from(readFileSync(path(folder, name)));

test("a file written by the app is read exactly", { skip }, () => {
  execFileSync(program, [folder, "known"]);
  const r = read(load("known.snowride"))!;
  assert.equal(r.damagedBytes, 0);
  assert.equal(r.missingChunks, 0);
  assert.equal(r.device, "Mac · 雪");
  assert.equal(r.stopped, true);
  assert.equal(r.durationUs, 30e6);
  assert.deepEqual(r.input.gps[0], {
    timestampUs: 800_000,
    lat: 45.5,
    lon: -150.25,
    accuracyM: 4,
    altitudeM: 1500,
  });
  assert.equal(r.input.pressure[0]!.hPa, 855);
  assert.equal(r.streams.acceleration.samples, 21 * 100);
  assert.ok(Math.abs(r.input.motion[0]!.meanMps2 - 10.1085) < 1e-3);
  assert.deepEqual(r.interruptions, [{ startUs: 10e6, endUs: 20e6 }]);
});
test("a killed writer leaves a readable file", { skip }, async () => {
  const child = spawn(program, [folder, "forever"]);
  await wait(1500);
  child.kill("SIGKILL");
  await new Promise((done) => child.on("exit", done));
  const bytes = load("killed.snowride"),
    r = read(bytes)!;
  assert.equal(r.stopped, false);
  assert.equal(r.missingChunks, 0);
  assert.ok(r.damagedBytes < 200);
  assert.ok(r.streams.acceleration.samples > 200);
});
test("a full disk keeps the file whole", { skip }, () => {
  const image = path(folder, "disk.dmg"),
    mount = path(folder, "disk");
  execFileSync("hdiutil", [
    ..."create -size 4m -fs HFS+ -volname SnowmateTest -quiet".split(" "),
    image,
  ]);
  execFileSync("hdiutil", [
    ..."attach -nobrowse -quiet -mountpoint".split(" "),
    mount,
    image,
  ]);
  try {
    execFileSync(program, [folder, "full", mount]);
  } finally {
    execFileSync("hdiutil", ["detach", "-force", "-quiet", mount]);
  }
  const r = read(load("full.snowride"))!;
  assert.ok(statSync(path(folder, "full.snowride")).size > 500_000);
  assert.equal(r.damagedBytes, 0);
  assert.equal(r.missingChunks, 0);
});
