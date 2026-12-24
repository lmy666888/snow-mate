// Serves a finished web build on this computer only. Unknown paths get the app, as a host would do.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [root, port] = process.argv.slice(2);
if (!root || !port) throw new Error('Usage: node scripts/serve-web.mjs <folder> <port>');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png' };
const index = await readFile(join(root, 'index.html'));
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = await readFile(join(root, path)).catch(() => null);
  res.setHeader('Content-Type', file ? (types[extname(path)] ?? 'application/octet-stream') : 'text/html');
  res.end(file ?? index);
}).listen(Number(port), '127.0.0.1');
