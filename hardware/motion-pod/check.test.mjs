import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  compareNets,
  expectedNets,
  firmwarePins,
  guideNets,
  parseNetlist,
  simulatedBoardProblems,
} from "./check.mjs";

const read = (path) =>
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"),
  main = read("firmware/motion-pod/src/main.cpp"),
  pins = firmwarePins(main),
  asNets = (nets) => new Map(Object.entries(nets));

test("a pin changed only in the firmware is found", () => {
  const nets = asNets(expectedNets(pins)),
    moved = firmwarePins(main.replace("kPinSdCs = D3", "kPinSdCs = D4"));
  assert.deepEqual(compareNets(nets, expectedNets(pins)), []);
  assert.match(compareNets(nets, expectedNets(moved)).join(), /SD_CS/);
  assert.match(
    simulatedBoardProblems(
      read("firmware/motion-pod/sim/pod.repl"),
      moved,
    ).join(),
    /SD chip select/,
  );
});
test("a missing and an extra connection are found", () => {
  const missing = asNets(expectedNets(pins));
  missing.get("GND").splice(1, 1);
  assert.equal(compareNets(missing, expectedNets(pins)).length, 1);
  const extra = asNets(expectedNets(pins));
  extra.set("VBUS", ["U1.5V", "U3.3V"]);
  assert.equal(compareNets(extra, expectedNets(pins)).length, 1);
});
test("netlist and wiring table are read", () => {
  const nets = parseNetlist(
    '<net code="1" name="/SCK" class="Default"><node ref="U1" pin="9" pinfunction="D8" pintype="bidirectional"/><node ref="U2" pin="4" pinfunction="SCK_4" pintype="input"/></net>' +
      '<net code="2" name="unconnected-(U1-D0-Pad1)"><node ref="U1" pin="1" pinfunction="D0"/></net>',
  );
  assert.deepEqual([...nets.keys()], ["SCK"]);
  assert.deepEqual(nets.get("SCK"), ["U1.D8", "U2.SCK"]);
  const guide = guideNets(read("docs/hardware-lab/BENCH_GUIDE.md"));
  assert.equal(Object.keys(guide).length, 9);
  assert.deepEqual(guide["U1.D9"], ["U2.SDO", "U3.SO"]);
  assert.deepEqual(guide["U1.D6"], ["SW1.1"]);
});
