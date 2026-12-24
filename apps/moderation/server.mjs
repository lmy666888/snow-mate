// Review console for the local stack. Only this computer can reach it.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
const env = Object.fromEntries(
  (await readFile(new URL("../mobile/.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
);
const api = new URL(env.EXPO_PUBLIC_SUPABASE_URL);
if (!["127.0.0.1", "localhost"].includes(api.hostname))
  throw new Error("The review console only works with a local Supabase");
const bundle = await build({
  entryPoints: [new URL("./src/main.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  write: false,
  // The publishable key. Rights come from the signed-in administrator, not from this page.
  define: {
    API_URL: JSON.stringify(api.origin),
    API_KEY: JSON.stringify(env.EXPO_PUBLIC_SUPABASE_KEY),
  },
});
const files = {
  "/": [
    "text/html; charset=utf-8",
    await readFile(new URL("./index.html", import.meta.url)),
  ],
  "/style.css": [
    "text/css",
    await readFile(new URL("./style.css", import.meta.url)),
  ],
  "/app.js": ["text/javascript", bundle.outputFiles[0].contents],
};
const port = Number(process.env.PORT ?? 4175);
createServer((req, res) => {
  const file = files[new URL(req.url, "http://localhost").pathname];
  if (!file || req.headers.host !== `127.0.0.1:${port}`) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": file[0],
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src ${api.origin}; connect-src ${api.origin}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
  });
  res.end(file[1]);
}).listen(port, "127.0.0.1", () =>
  console.log(`Review console: http://127.0.0.1:${port}`),
);
