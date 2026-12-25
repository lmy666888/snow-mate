/** `pnpm ride-world:pictures` draws the review pictures of the replay page.
 * Everything in them is demo data. */
import { fileURLToPath } from "node:url";
import type { Look } from "@snowmate/ride-track";
import {
  LOOKS,
  loadMessage,
} from "../apps/mobile/src/features/coach/replay/model";
import { demo, open, openPage } from "./ride-world-page";
const NAMES: Record<Look, string> = {
    sunset: "日落",
    dawn: "清晨",
    night: "夜滑",
  },
  folder = new URL("../docs/design/review/m1.1/", import.meta.url),
  browserOnce = open();
/** `id` null is the demo's invented mountain, any other makes a new land. */
async function take(look: Look, id: string | null, note: string) {
  const browser = await browserOnce,
    p = await openPage(browser, loadMessage(demo, 3, false, look, id), {
      width: 386,
      height: 440,
    }),
    shots: [string, string][] = [],
    shoot = async (label: string) => {
      await p.page.waitForTimeout(250);
      const data = (
        await p.page.screenshot({ type: "jpeg", quality: 90 })
      ).toString("base64");
      shots.push([`${NAMES[look]} · ${label}`, data]);
    };
  await p.say({ type: "seek", seconds: 225 });
  await shoot("俯视");
  await p.to3d();
  await shoot("跟随");
  await p.say({ type: "camera", camera: "first" });
  await p.say({ type: "seek", seconds: 227 });
  await shoot("第一人称");
  await p.page.close();
  const page = await browser.newPage({
    viewport: { width: 1140, height: 500 },
  });
  await page.route("http://sheet.test/", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px 8px 8px;background:#1b1433;color:#fff;font:600 17px system-ui,"PingFang SC";display:grid;grid-template-columns:repeat(3,1fr);width:max-content}
figure{margin:0 8px 8px}img{width:360px;display:block;border-radius:14px}figcaption{padding:0 2px 8px}p{grid-column:1/4;margin:0 10px 4px;font-size:14px;font-weight:500}</style>${shots
        .map(
          ([t, d]) =>
            `<figure><figcaption>${t}</figcaption><img src="data:image/jpeg;base64,${d}"></figure>`,
        )
        .join("")}<p>SIMULATED · ${note}</p>`,
    }),
  );
  await page.goto("http://sheet.test/");
  await page.screenshot({
    path: fileURLToPath(
      new URL(
        `ride-world-${id ? "own-" : ""}${LOOKS.findIndex((l) => l.look === look) + 1}-${look}.png`,
        folder,
      ),
    ),
    fullPage: true,
  });
  await page.close();
}
async function main() {
  await Promise.all([
    take("sunset", null, "演示滑行，虚构的雪山"),
    take("dawn", "ride-20270105-093000", "演示滑行，只用轨迹生成的雪山"),
    take("night", "ride-20270105-193000", "演示滑行，只用轨迹生成的雪山"),
  ]);
  await (await browserOnce).close();
}
void main();
