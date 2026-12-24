import { SECTOR, type ReadSector } from "./fat32";

/** Every sector the simulated card programmed, with the time it took. */
export interface Write {
  startUs: number;
  endUs: number;
  sector: number;
  data: Uint8Array;
}
const RECORD = 24 + SECTOR;

export function parseJournal(bytes: Uint8Array): Write[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return Array.from({ length: Math.floor(bytes.length / RECORD) }, (_, i) => {
    const at = i * RECORD,
      number = (offset: number) => Number(view.getBigUint64(at + offset, true));
    return {
      startUs: number(0),
      endUs: number(8),
      sector: number(16),
      data: bytes.subarray(at + 24, at + RECORD),
    };
  });
}

/** The card as it is when power fails at `cutUs`. A sector that is being
 * programmed is left half new and half old, which its checksum must catch. */
export function cardAt(
  formatted: Map<number, Uint8Array>,
  writes: Write[],
  cutUs = Infinity,
): ReadSector & { torn: number } {
  const sectors = new Map(formatted),
    empty = new Uint8Array(SECTOR);
  let torn = 0;
  for (const w of writes) {
    if (w.startUs >= cutUs) break;
    if (w.endUs <= cutUs) {
      sectors.set(w.sector, w.data);
      continue;
    }
    const half = (sectors.get(w.sector) ?? empty).slice();
    half.set(w.data.subarray(0, SECTOR / 2));
    sectors.set(w.sector, half);
    torn++;
  }
  return Object.assign((at: number) => sectors.get(at) ?? empty, { torn });
}
