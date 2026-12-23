// Draws every .json5 in this folder with WaveDrom. The SVGs are not committed:
// the security scan accepts no SVG, and the Lab's build draws them itself.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url),
  wavedrom = require("wavedrom"),
  skin = require("wavedrom/skins/default.js"),
  onml = require("onml"),
  json5 = require("json5"),
  here = fileURLToPath(new URL("./", import.meta.url));

export function drawTimings(folder) {
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(here).filter((f) => f.endsWith(".json5"))) {
    const source = json5.parse(readFileSync(join(here, name), "utf8"));
    writeFileSync(
      join(folder, name.replace(".json5", ".svg")),
      onml.stringify(wavedrom.renderAny(0, source, skin)),
    );
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  drawTimings(join(here, "../../../.local/hardware/timing"));
