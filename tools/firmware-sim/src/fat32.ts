import { closeSync, ftruncateSync, openSync, writeSync } from "node:fs";

/** A minimal FAT32 card: enough to format an image and to read files from the
 * root directory as a computer would after the card is removed. */
export type ReadSector = (sector: number) => Uint8Array;
export const SECTOR = 512;
const PARTITION = 8192,
  SECTORS = 4 * 1024 * 1024 * 2, // 4 GB
  RESERVED = 32,
  PER_CLUSTER = 64, // 32 KB, as cards of this size are sold
  FATS = 2;

function layout() {
  const volume = SECTORS - PARTITION,
    clusters = Math.floor((volume - RESERVED) / PER_CLUSTER),
    fatSectors = Math.ceil(((clusters + 2) * 4) / SECTOR);
  return { volume, fatSectors, data: PARTITION + RESERVED + FATS * fatSectors };
}

/** The non-empty sectors of a freshly formatted card. */
export function formattedSectors(): Map<number, Uint8Array> {
  const { volume, fatSectors, data } = layout(),
    sectors = new Map<number, Uint8Array>(),
    sector = () => new DataView(new ArrayBuffer(SECTOR)),
    put = (at: number, view: DataView) =>
      sectors.set(at, new Uint8Array(view.buffer)),
    text = (view: DataView, at: number, value: string) =>
      [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  const mbr = sector();
  mbr.setUint8(446 + 4, 0x0c);
  mbr.setUint32(446 + 8, PARTITION, true);
  mbr.setUint32(446 + 12, volume, true);
  mbr.setUint16(510, 0xaa55, true);
  put(0, mbr);
  const boot = sector();
  boot.setUint32(0, 0x9058eb, true);
  text(boot, 3, "SIMCARD ");
  boot.setUint16(11, SECTOR, true);
  boot.setUint8(13, PER_CLUSTER);
  boot.setUint16(14, RESERVED, true);
  boot.setUint8(16, FATS);
  boot.setUint8(21, 0xf8);
  boot.setUint32(28, PARTITION, true);
  boot.setUint32(32, volume, true);
  boot.setUint32(36, fatSectors, true);
  boot.setUint32(44, 2, true); // root directory cluster
  boot.setUint16(48, 1, true);
  boot.setUint8(66, 0x29);
  text(boot, 71, "SIMULATED  FAT32   ");
  boot.setUint16(510, 0xaa55, true);
  put(PARTITION, boot);
  const info = sector();
  info.setUint32(0, 0x41615252, true);
  info.setUint32(484, 0x61417272, true);
  info.setUint32(488, 0xffffffff, true);
  info.setUint32(492, 0xffffffff, true);
  info.setUint32(508, 0xaa550000, true);
  put(PARTITION + 1, info);
  for (let i = 0; i < FATS; i++) {
    const fat = sector();
    fat.setUint32(0, 0x0ffffff8, true);
    fat.setUint32(4, 0x0fffffff, true);
    fat.setUint32(8, 0x0fffffff, true);
    put(PARTITION + RESERVED + i * fatSectors, fat);
  }
  put(data, sector());
  return sectors;
}

export function writeImage(path: string, sectors: Map<number, Uint8Array>) {
  const file = openSync(path, "w");
  // Sparse: only written sectors use disk space.
  ftruncateSync(file, SECTORS * SECTOR);
  for (const [at, data] of sectors)
    writeSync(file, data, 0, SECTOR, at * SECTOR);
  closeSync(file);
}

export interface CardFile {
  name: string;
  size: number;
  /** Null when the cluster chain ends before the size in the directory. */
  bytes: Uint8Array | null;
}

export function readFiles(read: ReadSector): CardFile[] {
  const view = (at: number) => {
      const s = read(at);
      return new DataView(s.buffer, s.byteOffset, SECTOR);
    },
    start = view(0).getUint32(446 + 8, true),
    boot = view(start),
    perCluster = boot.getUint8(13),
    fat = start + boot.getUint16(14, true),
    data = fat + boot.getUint8(16) * boot.getUint32(36, true),
    chain = (cluster: number, limit: number) => {
      const result: number[] = [];
      while (cluster >= 2 && cluster < 0x0ffffff7 && result.length < limit) {
        result.push(cluster);
        cluster =
          view(fat + Math.floor(cluster / 128)).getUint32(
            (cluster % 128) * 4,
            true,
          ) & 0x0fffffff;
      }
      return result;
    },
    content = (clusters: number[]) => {
      const bytes = new Uint8Array(clusters.length * perCluster * SECTOR);
      clusters.forEach((c, i) => {
        for (let s = 0; s < perCluster; s++)
          bytes.set(
            read(data + (c - 2) * perCluster + s),
            (i * perCluster + s) * SECTOR,
          );
      });
      return bytes;
    },
    root = content(chain(boot.getUint32(44, true), 1000)),
    entries = new DataView(root.buffer),
    files: CardFile[] = [];
  for (let at = 0; at < root.length && root[at]; at += 32) {
    // Skip deleted entries, long names, folders and the volume label.
    if (root[at] === 0xe5 || entries.getUint8(at + 11) & 0x18) continue;
    const part = (from: number, to: number) =>
        String.fromCharCode(...root.subarray(at + from, at + to)).trimEnd(),
      size = entries.getUint32(at + 28, true),
      first =
        entries.getUint16(at + 20, true) * 65536 +
        entries.getUint16(at + 26, true),
      need = Math.ceil(size / (perCluster * SECTOR)),
      clusters = size ? chain(first, need) : [];
    files.push({
      name: `${part(0, 8)}.${part(8, 11)}`,
      size,
      bytes: clusters.length === need ? content(clusters).slice(0, size) : null,
    });
  }
  return files;
}
