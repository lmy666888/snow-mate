/** Packs the map page into one HTML text. Nothing in it can reach the network. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = resolve(fileURLToPath(import.meta.url), '../..');
export async function buildRideMap() {
 const { outputFiles } = await build({
  entryPoints: [resolve(root, 'apps/mobile/src/features/coach/replay/page/main.ts')],
  bundle: true, write: false, minify: true, format: 'iife', target: ['safari15', 'chrome90'], legalComments: 'none',
 });
 const library = resolve(root, 'node_modules/maplibre-gl');
 const license = readFileSync(resolve(library, 'LICENSE.txt'), 'utf8').replaceAll('--', '- -');
 // A closing tag inside a script would end it early.
 const safe = (code) => code.replace(/\/\/# sourceMappingURL=.*$/m, '').replace(/<\/script/gi, '<\\/script');
 const scripts = [safe(readFileSync(resolve(library, 'dist/maplibre-gl.js'), 'utf8')), safe(outputFiles[0].text)];
 const hashes = scripts.map((s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`).join(' ');
 const policy = `default-src 'none'; script-src ${hashes}; worker-src blob:; child-src blob:; img-src blob: data:; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'`;
 const css = readFileSync(resolve(library, 'dist/maplibre-gl.css'), 'utf8') + `
html,body,#map{margin:0;height:100%;background:#F9F4F8;overflow:hidden;-webkit-user-select:none;user-select:none}
.rider{width:16px;height:16px;border-radius:50%;background:#D2793F;border:3px solid #fff;box-shadow:0 1px 5px #0006}
.mark{width:20px;height:20px;border-radius:50%;color:#fff;font:700 13px/20px system-ui,sans-serif;text-align:center;border:2px solid #fff}`;
 const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><!--\nMapLibre GL JS\n${license}--><style>${css}</style></head><body><div id="map"></div><script>${scripts[0]}</script><script>${scripts[1]}</script></body></html>`;
 const directory = resolve(root, 'apps/mobile/src/generated');
 mkdirSync(directory, { recursive: true });
 writeFileSync(resolve(directory, 'rideMap.json'), JSON.stringify({ html }) + '\n');
 console.log(`Ride map page: ${Math.round(html.length / 1024)} kB`);
}
