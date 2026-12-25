/** `pnpm ride-world` shows the sample on this Mac. `--phone` also lets a phone in the
 * same Wi-Fi open it. Only the two built pages are served: they hold demo data only. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
const phone = process.argv.includes('--phone'), port = Number(process.env.PORT ?? 4180);
execFileSync('pnpm', ['run', 'build'], { cwd: import.meta.dirname, stdio: 'inherit' });
const pages = Object.fromEntries(['index.html', 'maplibre.html'].map((name) => [`/${name}`, readFileSync(new URL(`dist/${name}`, import.meta.url))]));
pages['/'] = pages['/index.html'];
createServer((request, response) => {
 const page = request.method === 'GET' && Object.hasOwn(pages, request.url) && pages[request.url];
 response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page || '');
}).listen(port, phone ? '0.0.0.0' : '127.0.0.1', () => {
 console.log(`\n在这台 Mac 上打开：http://127.0.0.1:${port}`);
 if (phone) for (const list of Object.values(networkInterfaces())) for (const a of list ?? [])
  if (a.family === 'IPv4' && !a.internal) console.log(`在同一 Wi-Fi 的 iPhone 上打开：http://${a.address}:${port}`);
 console.log('按 Control+C 停止。');
});
