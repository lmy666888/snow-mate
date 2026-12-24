import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { cardAt, parseJournal } from "./journal";
import { formattedSectors, readFiles, writeImage } from "./fat32";
import {
  compare,
  parseTrace,
  readable,
  type Comparison,
  type Trace,
} from "./analyse";
import { carvingInput } from "./input";
import { POD, ROOT, simulationFirmware } from "./firmware";
import { START_S, type Scenario } from "./scenarios";
import type { ParsedLog } from "@snowmate/motion-log";

export const RENODE_VERSION = "1.17.1";
const local = join(ROOT, ".local/renode");
export const renodePath = () =>
  process.env.RENODE ??
  [
    join(local, "Renode.app/Contents/MacOS/renode"),
    "/Applications/Renode.app/Contents/MacOS/renode",
    join(local, `renode_${RENODE_VERSION}-portable/renode`),
  ].find(existsSync) ??
  "";

/** Bootloader and SoftDevice that ship with the board's Arduino core. */
function bootloader() {
  const core =
      process.env.PLATFORMIO_CORE_DIR ?? join(ROOT, ".local/platformio"),
    folder = join(
      core,
      "packages/framework-arduinoadafruitnrf52/bootloader/Seeed_XIAO_nRF52840_Sense",
    ),
    name = "Seeed_XIAO_nRF52840_Sense_bootloader-0.6.2_s140_7.3.0.hex";
  if (!readdirSync(folder).includes(name)) throw new Error(`No ${name}`);
  return join(folder, name);
}

export interface Machine {
  hex: string;
  state: number;
  ringHead: number;
  ringTail: number;
}
/** Renode commands that power the pod up as it is after flashing. */
export function powerUp(m: Machine, dir: string) {
  const models = ["device", "timing", "imu", "card", "board", "rig"].map(
    (n) => `include @${POD}/sim/models/${n}.cs`,
  );
  return [
    ...models,
    "mach create",
    `machine LoadPlatformDescription @${POD}/sim/pod.repl`,
    "logLevel 3",
    "emulation SetGlobalAdvanceImmediately true",
    // Erased flash reads 0xFF.
    "flash FillWithRepeatingData [0xFF]",
    "info FillWithRepeatingData [0xFF]",
    `sysbus LoadHEX @${bootloader()}`,
    // The .hex is what gets flashed. The ELF's first segment also holds its
    // own headers, which would overwrite the end of the SoftDevice.
    `sysbus LoadHEX @${m.hex}`,
    // The bootloader starts an application only if its settings say so.
    "sysbus WriteDoubleWord 0xFF000 0x1",
    // FICR: page size, pages, device ID, part, variant.
    "sysbus WriteDoubleWord 0x10000010 0x1000",
    "sysbus WriteDoubleWord 0x10000014 0x100",
    "sysbus WriteDoubleWord 0x10000060 0x51D51D51",
    "sysbus WriteDoubleWord 0x10000064 0x51D51D51",
    "sysbus WriteDoubleWord 0x10000100 0x52840",
    "cpu VectorTableOffset 0x0",
    `card Open @${dir}/card.img @${dir}/journal.bin`,
    `imu LoadSamples @${dir}/input.bin`,
    `rig Watch @${dir}/trace.txt ${m.state} ${m.ringHead} ${m.ringTail}`,
  ];
}

export async function runRenode(script: string[], dir: string) {
  const renode = renodePath();
  if (!renode)
    throw new Error("Renode is missing: see firmware/motion-pod/sim/README.md");
  const path = join(dir, "run.resc");
  writeFileSync(
    path,
    [...script, "rig Close", "card Close", "quit", ""].join("\n"),
  );
  const child = spawn(renode, ["--console", "--disable-xwt", "--plain", path], {
    // An open stdin: at end of input Renode queues reads without limit and crashes after about 12 minutes.
    stdio: ["pipe", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  await new Promise((done) => child.on("close", done));
  writeFileSync(join(dir, "renode.txt"), output);
  if (!output.includes("Renode is quitting"))
    throw new Error(`Renode stopped early, see ${dir}/renode.txt`);
  const errors = output.split("\n").filter((l) => l.includes("[ERROR]"));
  if (errors.length) throw new Error(errors.slice(0, 5).join("\n"));
}

export interface PowerCut {
  atS: number;
  readable: boolean;
  /** From the last sample that can be read to the moment of the cut. */
  lostS: number;
  damagedBlocks: number;
  wrongValues: number;
  tornSector: boolean;
}
/** The pod started again with the card as the last power cut left it. */
export interface Restart {
  files: string[];
  oldLogUnchanged: boolean;
  newSamples: number;
  wrongValues: number;
}
export interface Run {
  midWriteCuts: PowerCut[];
  restart: Restart | null;
  log: ParsedLog | null;
  comparison: Comparison | null;
  trace: Trace;
  cuts: PowerCut[];
  bytes: Uint8Array | null;
  virtualS: number;
  wallS: number;
}

export async function simulate(scenario: Scenario, dir: string): Promise<Run> {
  mkdirSync(dir, { recursive: true });
  const firmware = simulationFirmware(),
    formatted = formattedSectors(),
    input = carvingInput(scenario.seconds + 20),
    // Long enough to finish even after the longest stall.
    virtualS = scenario.seconds + 6;
  writeImage(join(dir, "card.img"), formatted);
  writeFileSync(join(dir, "input.bin"), new Uint8Array(input.buffer));
  const script = powerUp(firmware, dir);
  if (scenario.imuClockErrorPercent)
    script.push(`imu SetClockError ${scenario.imuClockErrorPercent}`);
  if (scenario.fifoFrames)
    script.push(`imu CapacityOverride ${scenario.fifoFrames}`);
  if (scenario.bus)
    script.push(`spim3 Record @${dir}/bus.txt ${scenario.bus.join(" ")}`);
  script.push(`rig At ${START_S} "press" 0`);
  for (const [at, action, value] of scenario.actions ?? [])
    script.push(`rig At ${at} "${action}" ${value}`);
  script.push(`rig At ${scenario.seconds} "press" 0`);
  script.push(`emulation RunFor "${virtualS}"`);
  const started = Date.now();
  await runRenode(script, dir);
  const wallS = (Date.now() - started) / 1000,
    writes = parseJournal(readFileSync(join(dir, "journal.bin"))),
    trace = parseTrace(readFileSync(join(dir, "trace.txt"), "utf8")),
    bytes = readFiles(cardAt(formatted, writes))[0]?.bytes ?? null,
    log = readable(bytes),
    comparison = log && compare(log, input);
  if (bytes) writeFileSync(join(dir, "LOG00001.SMB"), bytes);

  const cuts: PowerCut[] = [],
    midWriteCuts: PowerCut[] = [];
  let restart: Restart | null = null;
  if (scenario.powerCuts && comparison) {
    const periodS = 0.005 / (1 + (scenario.imuClockErrorPercent ?? 0) / 100),
      sampledAt = (sequence: number) =>
        trace.stats.first_sample_us / 1e6 +
        (comparison.firstInput + sequence) * periodS,
      from = sampledAt(400) + 1;
    const cut = (atS: number): PowerCut => {
      const card = cardAt(formatted, writes, atS * 1e6),
        file = readFiles(card)[0],
        left = readable(file?.bytes ?? null);
      return {
        atS,
        readable: left !== null,
        lostS: left?.count
          ? atS - sampledAt(left.sequence[left.count - 1])
          : atS - sampledAt(0),
        damagedBlocks: left?.damage.corruptBlocks.length ?? 0,
        wrongValues: left?.count ? compare(left, input).wrongValues : 0,
        tornSector: card.torn > 0,
      };
    };
    // Fixed seed: the same moments on every run.
    let seed = 20261223;
    for (let i = 0; i < scenario.powerCuts; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      cuts.push(cut(from + (seed / 4294967296) * (scenario.seconds - from)));
    }
    // The card is rarely busy, so also cut in the middle of 200 writes. Data,
    // FAT, directory and FSInfo sectors all occur.
    const during = writes.filter((w) => w.startUs / 1e6 > from),
      step = Math.max(1, Math.floor(during.length / 200));
    for (let i = 0; i < during.length; i += step)
      midWriteCuts.push(cut((during[i].startUs + during[i].endUs) / 2e6));
    restart = await startAgain(
      join(dir, "restart"),
      cuts[cuts.length - 1].atS * 1e6,
    );
  }
  async function startAgain(folder: string, cutUs: number): Promise<Restart> {
    mkdirSync(folder, { recursive: true });
    const before = new Map(formatted);
    for (const w of writes) if (w.endUs <= cutUs) before.set(w.sector, w.data);
    writeImage(join(folder, "card.img"), before);
    writeFileSync(join(folder, "input.bin"), new Uint8Array(input.buffer));
    await runRenode(
      [
        ...powerUp(firmware, folder),
        `rig At ${START_S} "press" 0`,
        'rig At 15 "press" 0',
        'emulation RunFor "17"',
      ],
      folder,
    );
    const read = (s: Map<number, Uint8Array>) =>
        readFiles((at) => s.get(at) ?? new Uint8Array(512)),
      old = read(before)[0],
      after = readFiles(
        cardAt(before, parseJournal(readFileSync(join(folder, "journal.bin")))),
      ),
      fresh = readable(after[1]?.bytes ?? null);
    return {
      files: after.map((f) => f.name),
      oldLogUnchanged:
        !!old?.bytes &&
        !!after[0]?.bytes &&
        Buffer.compare(old.bytes, after[0].bytes) === 0,
      newSamples: fresh?.count ?? 0,
      wrongValues: fresh?.count ? compare(fresh, input).wrongValues : -1,
    };
  }
  rmSync(join(dir, "card.img"), { force: true });
  return {
    log,
    comparison,
    trace,
    cuts,
    midWriteCuts,
    restart,
    bytes,
    virtualS,
    wallS,
  };
}
