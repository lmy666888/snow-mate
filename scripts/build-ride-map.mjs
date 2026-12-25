/** Packs the replay page into one HTML text. Nothing in it can reach the network. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = resolve(fileURLToPath(import.meta.url), '../..');
export async function buildRideMap() {
 const { outputFiles } = await build({
  entryPoints: [resolve(root, 'apps/mobile/src/features/coach/replay/page/main.ts')],
  bundle: true, write: false, minify: true, format: 'iife', target: ['safari17', 'chrome110'], legalComments: 'none',
 });
 const license = readFileSync(resolve(root, 'node_modules/three/LICENSE'), 'utf8').replaceAll('--', '- -');
 // A closing tag inside a script would end it early.
 const script = outputFiles[0].text.replace(/\/\/# sourceMappingURL=.*$/m, '').replace(/<\/script/gi, '<\\/script');
 const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
 const policy = `default-src 'none'; script-src ${hash}; worker-src 'none'; child-src 'none'; img-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'`;
 const css = `
html,body,#map{margin:0;height:100%;background:#4B3A86;overflow:hidden;-webkit-user-select:none;user-select:none}
canvas{display:block;width:100%;height:100%}
.rider,.mark{position:absolute;left:0;top:0;border-radius:50%;box-sizing:border-box}
.rider{width:20px;height:20px;margin:-10px 0 0 -10px;background:#FFC24A;border:3px solid #fff;box-shadow:0 0 0 2px #2B1B54,0 2px 8px #0008;z-index:2}
.mark{width:24px;height:24px;margin:-12px 0 0 -12px;color:#fff;font:700 14px/20px system-ui,sans-serif;text-align:center;border:2px solid #fff}
.best{background:#5A2A86}.fall{background:#A03A12}`;
 const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><!--\nthree.js\n${license}--><style>${css}</style></head><body><div id="map"></div><script>${script}</script></body></html>`;
 const directory = resolve(root, 'apps/mobile/src/generated');
 mkdirSync(directory, { recursive: true });
 writeFileSync(resolve(directory, 'rideMap.json'), JSON.stringify({ html }) + '\n');
 console.log(`Ride map page: ${Math.round(html.length / 1024)} kB`);
}
