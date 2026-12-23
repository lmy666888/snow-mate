import "./build.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
// The browser itself blocks any upload: riders' videos stay on this computer.
const annotatePolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const port = Number(process.env.PORT ?? 4174);
const files = {
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
  "/lab/annotate": ["annotate.html", "text/html"],
  "/annotate.js": ["annotate.js", "text/javascript"],
  "/annotate.css": ["annotate.css", "text/css"],
  "/lab/simulation": ["simulation.html", "text/html"],
  "/simulation.js": ["simulation.js", "text/javascript"],
  "/simulation.css": ["simulation.css", "text/css"],
  ...Object.fromEntries(
    [
      "schematic-bench.png",
      "schematic-on-snow-concept.png",
      "sampling.svg",
      "chip-select.svg",
      "stall-1s.svg",
      "power-cut.svg",
    ].map((name) => [
      `/drawings/${name}`,
      [
        `drawings/${name}`,
        name.endsWith(".svg") ? "image/svg+xml" : "image/png",
      ],
    ]),
  ),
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
      ...(entry[0] === "annotate.html" && {
        "Content-Security-Policy": annotatePolicy,
      }),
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
