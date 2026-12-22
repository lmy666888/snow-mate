import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { parseArgs } from "node:util";
import {
  parseLog,
  qualityReport,
  stillReport,
  toMotionSample,
  toMotionSession,
  type QualityReport,
  type StillReport,
  type Triple,
} from "./index";

const usage = `Usage:
  pnpm motion-log report <file.SMB> [--json]
  pnpm motion-log still  <file.SMB> [--json]
      Only for recordings in which the pod was not moved.
  pnpm motion-log export <file.SMB> --started-at <ISO time> --stance <Regular|Goofy>
      [--owner <id>] --out <file.json>`;
const axes = (v: Triple, digits: number, unit: string) =>
  `X ${v[0].toFixed(digits)}  Y ${v[1].toFixed(digits)}  Z ${v[2].toFixed(digits)} ${unit}`;
const optional = (v: number | null, digits: number, unit: string) =>
  v === null ? "n/a (recording too short)" : `${v.toFixed(digits)} ${unit}`;

function printReport(r: QualityReport) {
  const rows: [string, string][] = [
    ["Origin", r.origin],
    ["Device / session", `${r.deviceId} / ${r.sessionId}`],
    ["Firmware / placement", `${r.firmwareVersion} / ${r.placement}`],
    ["Duration", `${r.durationSeconds.toFixed(2)} s`],
    ["Rate (nominal)", `${r.nominalHz} Hz`],
    ["Rate (measured)", optional(r.measuredHz, 3, "Hz")],
    ["IMU clock vs MCU", optional(r.imuClockPpm, 0, "ppm")],
    ["Jitter (RMS)", optional(r.jitterRmsUs, 1, "us")],
    ["Received / missing", `${r.received} / ${r.missing}`],
    [
      "Loss",
      `${(r.missingFraction * 100).toFixed(4)} % (largest gap ${r.largestGapSamples})`,
    ],
    [
      "File",
      `${r.endedNormally ? "ended normally" : r.totals ? `stopped: ${r.totals.reason}` : "INCOMPLETE: no end record"}, ${r.damage.corruptBlocks.length} corrupt blocks, ${r.damage.missingBlocks} missing blocks, ${r.damage.trailingBytes} trailing bytes`,
    ],
  ];
  if (r.totals)
    rows.push([
      "Device counters",
      `FIFO gaps ${r.totals.fifoGaps}, SD errors ${r.totals.sdErrors}, IMU errors ${r.totals.imuErrors}, longest SD write ${(r.totals.maxSdWriteUs / 1000).toFixed(0)} ms`,
    ]);
  if (r.temperatureC)
    rows.push([
      "Temperature",
      `${r.temperatureC.min} to ${r.temperatureC.max} C`,
    ]);
  if (r.still)
    rows.push(
      ["Still gyro bias", axes(r.still.gyroDps.mean, 3, "dps")],
      ["Still gyro noise", axes(r.still.gyroDps.std, 3, "dps")],
      ["Still acceleration", axes(r.still.accelerationMps2.mean, 3, "m/s2")],
      ["Still accel noise", axes(r.still.accelerationMps2.std, 4, "m/s2")],
      ["Still magnitude", `${r.still.gravityMps2.toFixed(3)} m/s2`],
    );
  rows.push([
    "Rotation per axis",
    r.rotationDeg
      ? `${axes(r.rotationDeg, 2, "deg")} (single-axis turns only)`
      : "n/a (missing samples or no still window)",
  ]);
  for (const [name, value] of rows) console.log(`${name.padEnd(22)}${value}`);
  for (const e of r.events)
    console.log(
      `Event                 ${e.name} at sequence ${e.sequence}, value ${e.value}`,
    );
}
function printStill(r: StillReport) {
  console.log("minute  temp C   gyro mean (dps)");
  for (const m of r.minutes)
    console.log(
      `${String(m.minute + 1).padStart(6)}  ${m.temperatureC.toFixed(1).padStart(6)}   ${axes(m.gyroDps, 4, "")}`,
    );
  console.log(
    `Largest bias change   ${r.maxBiasChangeDps ? axes(r.maxBiasChangeDps, 4, "dps") : "n/a (needs two minutes)"}`,
  );
  console.log(`Gyro noise (std)      ${axes(r.gyroDps.std, 4, "dps")}`);
  console.log(
    `Acceleration (mean)   ${axes(r.accelerationMps2.mean, 3, "m/s2")}`,
  );
  console.log(`Magnitude             ${r.gravityMps2.toFixed(3)} m/s2`);
}

async function main() {
  const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        "started-at": { type: "string" },
        stance: { type: "string" },
        owner: { type: "string", default: "local" },
        out: { type: "string" },
      },
    }),
    [command, path, ...rest] = positionals;
  if (!path || rest.length || !["report", "still", "export"].includes(command))
    throw new Error(usage);
  const log = parseLog(await readFile(path));
  if (command === "report") {
    const r = qualityReport(log);
    if (values.json) console.log(JSON.stringify(r, null, 2));
    else printReport(r);
    return;
  }
  if (command === "still") {
    const r = stillReport(log);
    if (values.json) console.log(JSON.stringify(r, null, 2));
    else printStill(r);
    return;
  }
  const { stance, out } = values,
    startedAtUtc = values["started-at"];
  if ((stance !== "Regular" && stance !== "Goofy") || !out || !startedAtUtc)
    throw new Error(usage);
  // Samples are streamed: two hours are 1.4 million of them.
  const session = toMotionSession(log, {
      ownerId: values.owner,
      startedAtUtc,
      stance,
    }),
    // "wx" refuses to overwrite an existing file.
    file = createWriteStream(out, { flags: "wx" });
  await once(file, "open");
  file.write(`{"session":${JSON.stringify(session)},"samples":[`);
  for (let i = 0; i < log.count; i++)
    if (
      !file.write((i ? ",\n" : "\n") + JSON.stringify(toMotionSample(log, i)))
    )
      await once(file, "drain");
  file.end("\n]}\n");
  await once(file, "finish");
  console.log(`Wrote ${log.count} ${session.origin} samples to ${out}`);
}
main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
