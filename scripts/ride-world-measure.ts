/** `pnpm ride-world:measure`: how long a picture of the replay takes on this
 * computer, how long opening takes, and whether opening and closing 20 times
 * gives the memory back. It says nothing about a phone. */
import { execFileSync } from "node:child_process";
import type { Browser } from "@playwright/test";
import type { RideDay, RunSegment } from "@snowmate/ride-track";
import {
  write,
  type ToPage,
} from "../apps/mobile/src/features/coach/replay/messages";
import { loadMessage } from "../apps/mobile/src/features/coach/replay/model";
import { demo, open, openPage, packed } from "./ride-world-page";
const ID = "ride-20270105-093000",
  // The picture in the App on an iPhone 14 Pro Max
  SIZE = { width: 386, height: 440, ratio: 3 },
  round = (v: number) => Math.round(v * 10) / 10;
type Timed = Window & { times: number[]; wait: boolean };
/** Times every picture, until the graphics chip is done with it. */
const stopwatch = `(() => {
  window.times = [];
  let gl = null;
  const get = HTMLCanvasElement.prototype.getContext, next = window.requestAnimationFrame.bind(window), one = new Uint8Array(4);
  HTMLCanvasElement.prototype.getContext = function (...a) { const c = get.apply(this, a); if (this.isConnected || a[1]) gl = c; return c; };
  window.requestAnimationFrame = (f) => next((t) => {
    const from = performance.now(); f(t);
    if (gl && !gl.isContextLost()) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one);
    window.times.push(performance.now() - from);
  });
})()`;
async function pictures(browser: Browser) {
  const p = await openPage(browser, loadMessage(demo, 3, false, "sunset", ID), {
      ...SIZE,
      script: stopwatch,
    }),
    client = await p.page.context().newCDPSession(p.page),
    rows = [];
  await p.to3d();
  for (const camera of ["third", "first"] as const)
    for (const rate of [1, 4]) {
      await client.send("Emulation.setCPUThrottlingRate", { rate });
      await p.say({ type: "camera", camera });
      await p.say({ type: "seek", seconds: 215 });
      await p.say({ type: "play" });
      await p.page.waitForTimeout(700);
      const from = p.heard.length;
      await p.page.evaluate(() => {
        (window as unknown as Timed).times = [];
      });
      await p.page.waitForTimeout(5000);
      const times = (
          await p.page.evaluate(() => (window as unknown as Timed).times)
        ).sort((a, b) => a - b),
        fps = p.heard
          .slice(from)
          .flatMap((m) => (m.type === "fps" ? [m.value] : []));
      rows.push({
        camera,
        cpu: rate === 1 ? "full speed" : `${rate}x slower`,
        medianMs: round(times[times.length >> 1]!),
        slowest1pMs: round(times[Math.floor(times.length * 0.99)]!),
        lowestFps: Math.min(...fps),
        level: p.heard.reduce(
          (l, m) => (m.type === "quality" ? m.level : l),
          0,
        ),
      });
      await p.say({ type: "pause" });
    }
  console.table(rows);
  await p.page.close();
}
/** A long day: the demo's runs again and again, each a little to the side. */
function longDay(times: number): RideDay {
  const runs = demo.segments.filter((s): s is RunSegment => s.kind === "run");
  return {
    ...demo,
    segments: Array.from({ length: times }, (_, k) =>
      runs.map((r, i) => ({
        ...r,
        number: k * runs.length + i + 1,
        track: r.track.map((piece) =>
          piece.map((p) => ({ ...p, lon: p.lon + k * 0.0004 })),
        ),
      })),
    ).flat(),
  };
}
async function opening(browser: Browser) {
  const rows = [];
  for (const [day, count] of [
    [demo, 10],
    [longDay(4), 40],
  ] as const) {
    const p = await openPage(
      browser,
      loadMessage(day, 3, false, "dawn", ID),
      SIZE,
    );
    rows.push({ runs: count, openedMs: p.openedMs });
    await p.page.close();
  }
  console.table(rows);
}
/** Opens and closes the page in a frame, as the App does in a browser. */
async function memory(browser: Browser, load: ToPage, rounds = 20) {
  const context = await browser.newContext({
      viewport: { width: 430, height: 500 },
      deviceScaleFactor: 2,
    }),
    page = await context.newPage(),
    client = await page.context().newCDPSession(page),
    system = await browser.newBrowserCDPSession();
  await page.route("http://app.test/", (r) =>
    r.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await page.goto("http://app.test/");
  await page.evaluate(`window.round = () => new Promise((done, fail) => {
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts");
    frame.style.cssText = "width:386px;height:440px;border:0";
    frame.srcdoc = ${JSON.stringify(packed())};
    const hear = (e) => {
      if (e.source !== frame.contentWindow) return;
      const { type } = JSON.parse(e.data);
      if (type === "failed") fail(new Error("failed"));
      if (type === "ready") frame.contentWindow.postMessage(${JSON.stringify(write(load))}, "*");
      if (type !== "loaded") return;
      frame.contentWindow.postMessage(${JSON.stringify(write({ type: "play" }))}, "*");
      setTimeout(() => {
        removeEventListener("message", hear);
        frame.remove();
        setTimeout(done, 200);
      }, 500);
    };
    addEventListener("message", hear);
    document.body.append(frame);
  })`);
  const megabytes = async () => {
    await client.send("HeapProfiler.collectGarbage");
    const { processInfo } = await system.send("SystemInfo.getProcessInfo"),
      of = (type: string) => {
        const ids = processInfo.filter((p) => p.type === type).map((p) => p.id);
        return ids.length
          ? Math.round(
              execFileSync("ps", ["-o", "rss=", "-p", ids.join(",")], {
                encoding: "utf8",
              })
                .trim()
                .split("\n")
                .reduce((s, v) => s + Number(v), 0) / 1024,
            )
          : 0;
      };
    const { usedSize } = await client.send("Runtime.getHeapUsage");
    return {
      inUse: Math.round(usedSize / 1048576),
      processes: processInfo.filter((p) => p.type === "renderer").length,
      pages: of("renderer"),
      graphics: of("GPU"),
    };
  };
  const rows = [{ closed: 0, ...(await megabytes()) }];
  for (let i = 1; i <= rounds; i++) {
    await page.evaluate(() =>
      (window as unknown as { round(): Promise<void> }).round(),
    );
    if (i % 4 === 0) rows.push({ closed: i, ...(await megabytes()) });
  }
  console.log("Memory in MB after closing the replay so many times");
  console.table(rows);
  await context.close();
}
async function main() {
  // One after the other, so that they do not slow each other down
  const wanted = process.argv[2],
    parts = [
      pictures,
      opening,
      (b: Browser) => memory(b, loadMessage(demo, 3, false, "sunset", ID)),
    ];
  for (const [i, part] of parts.entries()) {
    if (wanted && wanted !== ["pictures", "opening", "memory"][i]) continue;
    const browser = await open();
    await part(browser);
    await browser.close();
  }
}
void main();
