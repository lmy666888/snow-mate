import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
import { drawTimings } from "../../hardware/motion-pod/timing/render.mjs";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: {
    app: "src/main.ts",
    annotate: "src/annotate.ts",
    simulation: "src/simulation.ts",
  },
  bundle: true,
  format: "esm",
  outdir: "dist",
  sourcemap: true,
});
for (const name of [
  "index.html",
  "annotate.html",
  "simulation.html",
  "style.css",
  "annotate.css",
  "simulation.css",
])
  await copyFile(name, `dist/${name}`);
drawTimings("dist/drawings");
for (const name of ["schematic-bench.png", "schematic-on-snow-concept.png"])
  await copyFile(`../../docs/hardware-lab/${name}`, `dist/drawings/${name}`);
await copyFile(
  "../mobile/assets/fonts/Allura-Regular.ttf",
  "dist/Allura-Regular.ttf",
);
console.log("Hardware Lab built (local software simulation).");
