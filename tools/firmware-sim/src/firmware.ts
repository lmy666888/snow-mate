import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const POD = join(ROOT, "firmware/motion-pod");
export const SIMULATION_VERSION = "0.1.0-sim";
export type Build = "simulation" | "xiao_nrf52840_sense";
export const buildFile = (build: Build, name: string) =>
  join(POD, ".pio/build", build, name);

/** Global and local symbols of a 32-bit little-endian ELF file. */
export function symbols(elf: Uint8Array): Map<string, number> {
  const view = new DataView(elf.buffer, elf.byteOffset, elf.length),
    table = view.getUint32(32, true),
    size = view.getUint16(46, true),
    section = (i: number) => {
      const at = table + i * size,
        word = (k: number) => view.getUint32(at + k * 4, true);
      return { type: word(1), offset: word(4), size: word(5), link: word(6) };
    },
    found = new Map<string, number>();
  for (let i = 0; i < view.getUint16(48, true); i++) {
    const s = section(i);
    if (s.type !== 2) continue;
    const names = section(s.link).offset;
    for (let at = s.offset; at < s.offset + s.size; at += 16) {
      const from = names + view.getUint32(at, true);
      found.set(
        Buffer.from(elf.subarray(from, elf.indexOf(0, from))).toString(),
        view.getUint32(at + 4, true),
      );
    }
  }
  return found;
}

/** Refuses the production build: a simulated run of it would write a log that
 * claims to come from a sensor. */
export function simulationFirmware() {
  const elfPath = buildFile("simulation", "firmware.elf"),
    hex = buildFile("simulation", "firmware.hex");
  if (!existsSync(elfPath) || !existsSync(hex))
    throw new Error("Build the simulation firmware first: pnpm sim:build");
  const elf = readFileSync(elfPath);
  if (!elf.includes(`${SIMULATION_VERSION}\0`))
    throw new Error("This is not the simulation build");
  const all = symbols(elf),
    at = (name: string) => {
      const value = all.get(`_ZN12_GLOBAL__N_1${name.length}${name}E`);
      if (value === undefined) throw new Error(`No symbol ${name}`);
      return value;
    },
    ring = at("ring");
  return {
    hex,
    state: at("state"),
    ringHead: ring + 160 * 512,
    ringTail: ring + 160 * 512 + 4,
  };
}
