/** Packs the sample into one closed page per engine. Neither can reach the network:
 * the same rules as scripts/build-ride-map.mjs. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { clipData } from "./src/data";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url)),
  text = (path: string) => readFileSync(here(path), "utf8"),
  library = "../../node_modules/maplibre-gl/";
const safe = (code: string) =>
  code
    .replace(/\/\/# sourceMappingURL=.*$/m, "")
    .replace(/<\/script/gi, "<\\/script");
async function pack(entry: string) {
  const { outputFiles } = await build({
    entryPoints: [here(entry)],
    bundle: true,
    write: false,
    minify: true,
    format: "iife",
    target: ["safari17", "chrome110"],
    legalComments: "none",
    plugins: [
      {
        name: "clip",
        setup(b) {
          b.onResolve({ filter: /^clip$/ }, () => ({
            path: "clip",
            namespace: "clip",
          }));
          b.onLoad({ filter: /.*/, namespace: "clip" }, () => ({
            contents: JSON.stringify(clipData()),
            loader: "json",
          }));
        },
      },
    ],
  });
  return safe(outputFiles[0]!.text);
}
function page(
  name: string,
  other: [string, string],
  scripts: string[],
  css: string,
  license: string,
) {
  const hashes = scripts
      .map((s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`)
      .join(" "),
    policy = `default-src 'none'; script-src ${hashes}; worker-src blob:; child-src blob:; img-src blob: data:; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'`,
    choice = (kind: string, list: [string, string][]) =>
      `<div class="group" role="group">${list.map(([v, t]) => `<button data-${kind}="${v}" aria-pressed="false">${t}</button>`).join("")}</div>`;
  return `<!doctype html><html lang="zh" data-look="sunset"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>滑行回放样片 · ${name}</title><!--
${license.replaceAll("--", "- -")}--><style>${css}</style></head><body><div id="world"></div>
<header>${choice("look", [
    ["sunset", "日落"],
    ["dawn", "清晨"],
    ["night", "夜滑"],
  ])}${choice("camera", [
    ["third", "跟随"],
    ["first", "第一人称"],
  ])}</header>
<footer><div class="note"><span class="key left"></span>左弯：整条，中间有白线<span class="key right"></span>右弯：箭头纹</div>
<div class="panel"><button id="play">播放</button><input id="bar" type="range" min="0" max="15" step="0.01" value="0" aria-label="样片位置"><span id="clock"></span></div>
<div class="note"><b>SIMULATED</b> 演示滑行，虚构的雪山，不能用于导航。${name} 样片。<span id="fps"></span> <a href="${other[1]}">看 ${other[0]} 版</a></div></footer>
<div id="problem">正在生成雪山…</div>${scripts.map((s) => `<script>${s}</script>`).join("")}</body></html>`;
}
export async function buildSample() {
  const css = text("src/page.css"),
    [three, map] = await Promise.all([
      pack("src/main-three.ts"),
      pack("src/main-maplibre.ts"),
    ]),
    engine = safe(text(`${library}dist/maplibre-gl.js`));
  const pages = {
    "index.html": page(
      "Three.js",
      ["MapLibre", "maplibre.html"],
      [three!],
      css,
      `three.js\n${text("../../node_modules/three/LICENSE")}`,
    ),
    "maplibre.html": page(
      "MapLibre",
      ["Three.js", "index.html"],
      [engine, map!],
      text(`${library}dist/maplibre-gl.css`) + css,
      `MapLibre GL JS\n${text(`${library}LICENSE.txt`)}`,
    ),
  };
  mkdirSync(here("dist"), { recursive: true });
  for (const [name, html] of Object.entries(pages)) {
    writeFileSync(here(`dist/${name}`), html);
    console.log(
      `${name}: ${Math.round(html.length / 1024)} kB, ${Math.round(gzipSync(html).length / 1024)} kB compressed`,
    );
  }
  return pages;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await buildSample();
