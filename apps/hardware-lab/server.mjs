import "./build.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const port = Number(process.env.PORT ?? 4174);
const files = {
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
  "/Allura-Regular.ttf": ["Allura-Regular.ttf", "font/ttf"],
};
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const entry =
    files[path] ??
    (path === "/" || path === "/lab/hardware"
      ? ["index.html", "text/html"]
      : null);
  if (!entry) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  try {
    res.writeHead(200, {
      "Content-Type": entry[1],
      "Cache-Control": "no-store",
    });
    res.end(await readFile(new URL(`./dist/${entry[0]}`, import.meta.url)));
  } catch {
    res.writeHead(500);
    res.end("Build unavailable");
  }
}).listen(port, "127.0.0.1", () =>
  console.log(
    `Hardware Lab: http://127.0.0.1:${port}/lab/hardware (loopback only)`,
  ),
);
