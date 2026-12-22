import { readFileSync } from "node:fs";
import { crc32 } from "../../../tools/motion-log/src/parse";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
export const FRAME_US = 1e6 / 30;
/** Frames of synthetic-ride.webm that flash white: the knocks. */
export const knockFrames = [30, 45, 60, 780, 795, 810];
export const clip = read("./fixtures/synthetic-ride.webm");
/** The pod starts 2 s before the camera and its clock runs 1% fast. */
export const toSensorUs = (videoUs: number) => (videoUs + 2e6) * 1.01;

/** A log for the clip, with invented motion. `sessionId` tells two apart. */
export function rideLog({ real = false, sessionId = 0x51de } = {}): Buffer {
  const header = Buffer.from(
      read("../../../tools/motion-log/tests/fixtures/normal.smb").subarray(
        0,
        512,
      ),
    ),
    blocks = [header],
    seal = (b: Buffer) => b.writeUInt32LE(crc32(b.subarray(0, 508)), 508),
    count = Math.floor(toSensorUs(28e6) / 5000),
    perG = 32768 / header.readUInt16LE(44),
    // Contact happens just before the frame that first shows it.
    knocks = knockFrames.map((f) => toSensorUs(f * FRAME_US - 8000));
  header.writeUInt32LE(sessionId, 8);
  header[41] = real ? 0 : 1;
  seal(header);
  for (let first = 0; first < count; first += 26) {
    const n = Math.min(26, count - first),
      b = Buffer.alloc(512);
    b.write("SMB1", 0, "latin1");
    b[4] = 1;
    b[5] = 1;
    b.writeUInt16LE(n, 6);
    b.writeUInt32LE(sessionId, 8);
    b.writeUInt32LE(blocks.length, 12);
    b.writeUInt32LE(first, 16);
    b.writeUInt32LE(first + n - 1, 20);
    b.writeBigUInt64LE(BigInt((first + n - 1) * 5000), 24);
    for (let k = 0; k < n; k++) {
      const at = 40 + k * 18,
        us = (first + k) * 5000,
        riding = us > 8e6 && us < 24e6 ? Math.sin(us / 4e5) : 0,
        hit = knocks.some((t) => us >= t && us < t + 5000) ? 5 : 0;
      b.writeUInt32LE(us, at);
      [riding * 0.4, 0, 1 + hit].forEach((g, axis) =>
        b.writeInt16LE(Math.round(g * perG), at + 4 + axis * 2),
      );
      b.writeInt16LE(Math.round(riding * 3000), at + 10);
    }
    seal(b);
    blocks.push(b);
  }
  return Buffer.concat(blocks);
}
