import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "esm",
  outfile: "dist/app.js",
  sourcemap: true,
});
for (const name of ["index.html", "style.css"])
  await copyFile(name, `dist/${name}`);
await copyFile(
  "../mobile/assets/fonts/Allura-Regular.ttf",
  "dist/Allura-Regular.ttf",
);
console.log("Hardware Lab built (local software simulation).");
