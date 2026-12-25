/** Prints the self check of a recording exported from a phone:
 * pnpm ride-file <file.snowride>. Shows no places. Everything stays on this computer. */
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import {
  analyseRecording,
  recordingReader,
} from "../packages/ride-recording/src/index";
// No top-level await: tsx builds this file as CommonJS, which has none.
async function main() {
  const given = process.argv[2];
  if (!given) throw new Error("请写上文件路径：pnpm ride-file 文件路径");
  // pnpm changes to the project folder first. The path belongs to the folder of the terminal.
  const file = resolve(process.env.INIT_CWD ?? ".", given),
    reader = recordingReader();
  for await (const block of createReadStream(file, { highWaterMark: 1 << 18 }))
    reader.push(Uint8Array.from(block as Buffer));
  const r = reader.finish();
  if (!r) throw new Error("没有可读的记录");
  const min = (us: number) => (us / 6e7).toFixed(1);
  console.log(
    `来源 ${r.input.origin}，${r.device || "设备未知"}，时长 ${min(r.durationUs)} 分钟`,
  );
  if (r.damagedStart)
    console.log("文件开头有损坏，来源可能无法确认。其余完好的内容都已读出。");
  console.log(
    `${r.stopped ? "正常停止" : "没有正常停止"}，损坏 ${r.damagedBytes} 字节，缺少 ${r.missingChunks} 块`,
  );
  console.table(
    Object.fromEntries(
      Object.entries(r.streams).map(([name, s]) => [
        name,
        {
          样本: s.samples,
          "频率 Hz": s.hz && Number(s.hz.toFixed(2)),
          "最长中断 s": Number(s.longestS.toFixed(1)),
          "总缺口 s": Number(s.lostS.toFixed(1)),
        },
      ]),
    ),
  );
  for (const g of r.interruptions)
    console.log(`完全没有记录：第 ${min(g.startUs)} 到 ${min(g.endUs)} 分钟`);
  const phone = r.events.filter((e) => e.name === "phone"),
    battery = [phone[0], phone.at(-1)].map((e) =>
      Math.round(Number(e?.detail.battery) * 100),
    );
  if (phone.length) console.log(`电量 ${battery[0]}% → ${battery[1]}%`);
  for (const e of r.events.filter((e) => e.name !== "phone"))
    console.log(`${min(e.timestampUs)} 分钟：${e.name}`, e.detail);
  const day = analyseRecording(r);
  console.log(
    `${day.segments.filter((s) => s.kind === "run").length} 趟，${day.segments.filter((s) => s.kind === "lift").length} 次缆车`,
  );
}
main().catch((e: NodeJS.ErrnoException) => {
  console.error(`✗ ${e.code === "ENOENT" ? "找不到这个文件" : e.message}`);
  process.exitCode = 1;
});
