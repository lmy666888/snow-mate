/** `pnpm ride-world:measure` compares both engines on this computer. It says
 * nothing about a phone: only the ratio between the two is of use. */
import { buildSample } from "./build";
import { open, openPage, type WithSample } from "./browser";
await buildSample();
const browser = await open(),
  rows: Record<string, unknown>[] = [];
// One after the other, so that they do not slow each other down
for (const name of ["index", "maplibre"] as const) {
  // The size of an iPhone 14 Pro Max
  const { page, openedMs } = await openPage(browser, name, 3, 932),
    client = await page.context().newCDPSession(page);
  for (const camera of ["third", "first"] as const)
    for (const slower of [1, 4]) {
      await client.send("Emulation.setCPUThrottlingRate", { rate: slower });
      const times = await page.evaluate(async (camera) => {
        const { sample } = window as WithSample,
          list: number[] = [];
        sample.set({ look: "sunset", camera, at: 0 });
        for (let i = 0; i < 260; i++) {
          const t = performance.now();
          sample.draw((i * 15) / 260);
          if (i >= 20) list.push(performance.now() - t);
          if (i % 10 === 0) await new Promise(requestAnimationFrame);
        }
        return list.sort((a, b) => a - b);
      }, camera);
      rows.push({
        engine: name === "index" ? "Three.js" : "MapLibre",
        camera,
        cpu: `${slower}x slower`,
        medianMs: Number(times[120]!.toFixed(1)),
        slowest1pMs: Number(times[237]!.toFixed(1)),
        openedMs,
      });
    }
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.evaluate(() =>
    (window as WithSample).sample.set({ camera: "third", at: 0 }),
  );
  await page.click("#play");
  await page.waitForFunction(
    () => document.getElementById("play")!.textContent === "重播",
    null,
    { timeout: 40_000 },
  );
  console.log(
    name,
    await page.textContent("#fps"),
    await page.evaluate(() => (window as WithSample).sample.size()),
  );
  await page.close();
}
console.table(rows);
await browser.close();
