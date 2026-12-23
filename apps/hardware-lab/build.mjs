import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: { app: "src/main.ts", annotate: "src/annotate.ts" },
  bundle: true,
  format: "esm",
  outdir: "dist",
  sourcemap: true,
});
for (const name of ["index.html", "annotate.html", "style.css", "annotate.css"])
  await copyFile(name, `dist/${name}`);
await copyFile(
  "../mobile/assets/fonts/Allura-Regular.ttf",
  "dist/Allura-Regular.ttf",
);
console.log("Hardware Lab built (local software simulation).");
