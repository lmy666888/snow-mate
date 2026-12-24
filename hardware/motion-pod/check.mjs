// Compares the exported netlist with the firmware, the wiring guide and the
// simulated board. Run export.sh first. `--write` also updates the
// committed drawings (PNG, the only image type the security scan accepts in
// docs/hardware-lab) and the BOM.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url)),
  text = (path) => readFileSync(root + path, "utf8");

/** Net name -> list of "part.pin", with the pin's printed name. */
export function parseNetlist(xml) {
  const nets = new Map();
  for (const [, attributes, body] of xml.matchAll(
    /<net ([^>]*)>([\s\S]*?)<\/net>/g,
  )) {
    const name = attributes.match(/name="([^"]*)"/)[1].replace(/^\//, "");
    if (name.startsWith("unconnected-")) continue;
    nets.set(
      name,
      [...body.matchAll(/<node ([^>]*)\/?>/g)].map(([, node]) => {
        // KiCad writes a pin's name as "name_number".
        const get = (key) => node.match(new RegExp(` ?\\b${key}="([^"]*)"`))[1],
          label = get("pinfunction"),
          number = `_${get("pin")}`;
        return `${get("ref")}.${label.endsWith(number) ? label.slice(0, -number.length) : label}`;
      }),
    );
  }
  return nets;
}

/** Signal -> board pin, from the constants in main.cpp. The SPI pins are the
 * board definition's (PIN_SPI_SCK, _MISO, _MOSI in its variant.h). */
export function firmwarePins(source) {
  const pin = (constant) => {
    const found = source.match(new RegExp(`\\b${constant} = (D\\d+)\\b`));
    if (!found) throw new Error(`${constant} not found in main.cpp`);
    return found[1];
  };
  return {
    IMU_CS: pin("kPinImuCs"),
    IMU_INT1: pin("kPinImuInt"),
    SD_CS: pin("kPinSdCs"),
    BUTTON: pin("kPinButton"),
    SCK: "D8",
    MISO: "D9",
    MOSI: "D10",
  };
}

/** Everything that is connected, and nothing else. */
export function expectedNets(pins) {
  return {
    "3V3": ["U1.3V3", "U2.3V3", "U3.3V"],
    GND: ["U1.GND", "U2.GND", "U2.GND", "U3.GND", "SW1.2"],
    SCK: [`U1.${pins.SCK}`, "U2.SCK", "U3.CLK"],
    MISO: [`U1.${pins.MISO}`, "U2.SDO", "U3.SO"],
    MOSI: [`U1.${pins.MOSI}`, "U2.SDI", "U3.SI"],
    IMU_CS: [`U1.${pins.IMU_CS}`, "U2.CS"],
    IMU_INT1: [`U1.${pins.IMU_INT1}`, "U2.IT1"],
    SD_CS: [`U1.${pins.SD_CS}`, "U3.CS"],
    BUTTON: [`U1.${pins.BUTTON}`, "SW1.1"],
  };
}

export function compareNets(nets, expected) {
  const problems = [];
  for (const name of new Set([...nets.keys(), ...Object.keys(expected)])) {
    const drawn = [...(nets.get(name) ?? [])].sort().join(" "),
      wanted = [...(expected[name] ?? [])].sort().join(" ");
    if (drawn !== wanted)
      problems.push(`${name}: drawn [${drawn}], expected [${wanted}]`);
  }
  return problems;
}

/** The wiring table in BENCH_GUIDE.md as the same kind of nets. */
export function guideNets(guide) {
  const columns = { 1: "U2", 2: "U3", 3: "SW1" },
    nets = {},
    names = { "3.3V": "3V3", 一侧: "2", 另一侧: "1" },
    table = guide.split("## 2. 接线表")[1].split("\n## ")[0];
  for (const line of table
    .split("\n")
    .filter((l) => /^\| (D\d|3V3|GND)/.test(l))) {
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    nets[`U1.${cells[0]}`] = Object.entries(columns)
      .filter(([i]) => cells[i])
      .map(([i, part]) => {
        const label = cells[i].replace(/ \(.*/, "");
        return `${part}.${names[label] ?? label}`;
      });
  }
  return nets;
}

// Board pin -> chip pin, from the board definition's variant.cpp.
const chip = { D1: [0, 3], D2: [0, 28], D3: [0, 29], D6: [1, 11] };
export function simulatedBoardProblems(repl, pins) {
  const block = (name) =>
      repl.split(new RegExp(`^${name}: `, "m"))[1].split("\n\n")[0],
    problems = [],
    need = (ok, what) => ok || problems.push(`pod.repl: ${what}`);
  const [imuCs, sdCs, int, button] = [
    pins.IMU_CS,
    pins.SD_CS,
    pins.IMU_INT1,
    pins.BUTTON,
  ].map((p) => chip[p] ?? []);
  need(
    imuCs[0] === 0 && block("gpio0").includes(`\n    ${imuCs[1]} -> spim3@0`),
    "IMU chip select",
  );
  need(
    sdCs[0] === 0 && block("gpio0").includes(`\n    ${sdCs[1]} -> spim3@1`),
    "SD chip select",
  );
  need(new RegExp(`-> gpio${int[0]}@${int[1]}\\b`).test(block("imu")), "INT1");
  need(
    new RegExp(`-> gpio${button[0]}@${button[1]}\\b`).test(block("rig")),
    "button",
  );
  return problems;
}

const here = "hardware/motion-pod/",
  out = ".local/hardware/",
  drawings = ["bench", "on-snow-concept"],
  png = (sheet) => `docs/hardware-lab/schematic-${sheet}.png`,
  sha256 = (path) =>
    createHash("sha256")
      .update(readFileSync(root + path))
      .digest("hex");
/** Which schematic each committed drawing shows. */
const drawingHashes = () =>
  Object.fromEntries(
    drawings.map((sheet) => [
      sheet,
      {
        schematic: sha256(`${here}${sheet}.kicad_sch`),
        png: sha256(png(sheet)),
      },
    ]),
  );

async function draw() {
  const { chromium } = await import("@playwright/test"),
    browser = await chromium.launch(),
    page = await browser.newPage({ viewport: { width: 1800, height: 1300 } });
  for (const sheet of drawings) {
    await page.setContent(
      `<style>body{margin:0}svg{display:block;width:1800px;height:auto}</style>${text(`${out}${sheet}.svg`).replace(/^[^]*?(?=<svg)/, "")}`,
    );
    await page
      .locator("svg")
      .first()
      .screenshot({ path: root + png(sheet) });
  }
  await browser.close();
  writeFileSync(
    `${root}${here}drawings.json`,
    `${JSON.stringify(drawingHashes(), null, 2)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write")) {
    await draw();
    writeFileSync(`${root}${here}bom.csv`, text(`${out}bom.csv`));
  }
  const pins = firmwarePins(text("firmware/motion-pod/src/main.cpp")),
    nets = parseNetlist(text(`${out}bench.net.xml`)),
    problems = compareNets(nets, expectedNets(pins));
  const guide = guideNets(text("docs/hardware-lab/BENCH_GUIDE.md")),
    drawn = Object.fromEntries(
      [...nets.values()].map((nodes) => {
        const pin = nodes.find((n) => n.startsWith("U1."));
        return [pin, [...new Set(nodes)].filter((n) => n !== pin)];
      }),
    );
  problems.push(
    ...compareNets(new Map(Object.entries(guide)), drawn).map(
      (p) => `BENCH_GUIDE.md ${p}`,
    ),
    ...simulatedBoardProblems(text("firmware/motion-pod/sim/pod.repl"), pins),
  );
  for (const sheet of drawings)
    if (!text(`${out}${sheet}.erc.txt`).includes("Errors 0  Warnings 0"))
      problems.push(`${sheet}: ERC is not clean`);
  if (
    JSON.stringify(JSON.parse(text(`${here}drawings.json`))) !==
    JSON.stringify(drawingHashes())
  )
    problems.push("the PNG drawings do not belong to these schematics");
  if (!text(`${out}on-snow-concept.svg`).includes("CONCEPT"))
    problems.push("the on-snow sketch is not marked CONCEPT");
  if (text(`${here}bom.csv`) !== text(`${out}bom.csv`))
    problems.push("bom.csv is out of date");
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`Schematic matches the firmware: ${nets.size} nets, ERC clean`);
}
