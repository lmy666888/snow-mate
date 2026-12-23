// A simulated log must never pass for a real one, and the other way round.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { buildFile, POD, type Build } from "../src/firmware";

const main = readFileSync(join(POD, "src/main.cpp"), "utf8"),
  ini = readFileSync(join(POD, "platformio.ini"), "utf8"),
  // CI sets this, so that a missing build cannot skip the check there.
  required = process.env.REQUIRE_FIRMWARE_BUILDS === "1";

test("only POD_SIMULATION changes the source, together with the version", () => {
  const branches = main.match(
    /#ifdef POD_SIMULATION\n([\s\S]*?)#else\n([\s\S]*?)#endif/,
  );
  assert.ok(branches);
  assert.match(branches[1], /kFirmwareVersion\[\] = "0\.1\.0-sim";/);
  assert.match(branches[1], /kSource = kTestFixture;/);
  assert.match(branches[2], /kFirmwareVersion\[\] = "0\.1\.0";/);
  assert.match(branches[2], /kSource = kSensor;/);
  assert.equal(main.match(/POD_SIMULATION/g)?.length, 1);
  assert.deepEqual(main.match(/\.source = .*/g), [".source = kSource;"]);
  const format = readFileSync(
    join(POD, "lib/motion_core/log_format.h"),
    "utf8",
  );
  assert.match(format, /kSensor = 0\b/);
  assert.match(format, /kTestFixture = 1\b/);
});

test("the default build is the real one", () => {
  const [, production, simulation] = ini.split(/^\[env:.*\]$/m);
  assert.doesNotMatch(production, /POD_SIMULATION/);
  assert.match(simulation, /-DPOD_SIMULATION/);
  assert.match(ini, /default_envs = xiao_nrf52840_sense\n/);
});

for (const [build, version, other] of [
  ["xiao_nrf52840_sense", "0.1.0\0", "0.1.0-sim\0"],
  ["simulation", "0.1.0-sim\0", "\0" + "0.1.0\0"],
] as [Build, string, string][])
  test(`the ${build} binary carries only its own version`, (t) => {
    const path = buildFile(build, "firmware.elf");
    if (!required && !existsSync(path)) return t.skip("not built");
    const elf = readFileSync(path);
    assert.ok(elf.includes(version));
    assert.ok(!elf.includes(other));
  });
