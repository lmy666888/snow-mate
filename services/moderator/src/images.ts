import { Worker } from "node:worker_threads";
export interface CleanImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}
interface Header {
  width: number;
  height: number;
  orientation: number;
}
const MAX_BYTES = 8 * 1024 * 1024;
/** Reads the size before decoding, and the EXIF orientation because EXIF itself is dropped. */
export function readHeader(b: Uint8Array): Header {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 4 || b.length > MAX_BYTES || view.getUint16(0) !== 0xffd8)
    throw new Error("Not a usable JPEG");
  let at = 2,
    orientation = 1;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) throw new Error("Broken JPEG");
    const marker = b[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) throw new Error("Broken JPEG");
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      const height = view.getUint16(at + 5),
        width = view.getUint16(at + 7);
      if (!width || !height || width * height > 40_000_000)
        throw new Error("Picture too large");
      return { width, height, orientation };
    }
    if (marker === 0xe1)
      orientation = exifOrientation(b.subarray(at + 4, at + 2 + length));
    if (marker === 0xda) break;
    at += 2 + length;
  }
  throw new Error("Broken JPEG");
}
function exifOrientation(exif: Uint8Array): number {
  try {
    if (Buffer.from(exif.subarray(0, 4)).toString("latin1") !== "Exif")
      return 1;
    const tiff = new DataView(
        exif.buffer,
        exif.byteOffset + 6,
        exif.byteLength - 6,
      ),
      little = tiff.getUint16(0) === 0x4949;
    const directory = tiff.getUint32(4, little);
    for (let i = 0; i < tiff.getUint16(directory, little); i++) {
      const entry = directory + 2 + i * 12;
      if (tiff.getUint16(entry, little) === 0x0112) {
        const value = tiff.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  } catch {
    // Unreadable metadata is dropped like all other metadata.
  }
  return 1;
}
/** Pixels only: decoded, turned upright, reduced and encoded again. No metadata survives. */
export async function cleanImage(
  bytes: Uint8Array,
  { maxSide = 1600, timeoutMs = 15_000 } = {},
): Promise<CleanImage> {
  const { orientation } = readHeader(bytes);
  const worker = new Worker(new URL("./image-worker.mjs", import.meta.url), {
    workerData: { bytes, orientation, maxSide },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 512 },
  });
  let timer: NodeJS.Timeout;
  try {
    const clean = await new Promise<CleanImage>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error("Picture took too long")),
        timeoutMs,
      );
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Picture not processed")));
    });
    if (hasMetadata(clean.bytes)) throw new Error("Metadata left in picture");
    return clean;
  } finally {
    clearTimeout(timer!);
    await worker.terminate();
  }
}
/** True for any application or comment segment except the plain JFIF header. */
export function hasMetadata(b: Uint8Array): boolean {
  for (let at = 2; at + 4 < b.length;) {
    const marker = b[at + 1];
    if (marker === 0xda) return false;
    if ((marker > 0xe0 && marker <= 0xef) || marker === 0xfe) return true;
    at += 2 + (b[at + 2] << 8) + b[at + 3];
  }
  return false;
}
