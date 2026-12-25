/**
 * The .snowride file. The phone appends one group of chunks a second; nothing
 * is ever rewritten. Everything is little-endian.
 *
 *   "SNWR"  version u8  kind u8  0 u16  sequence u32  length u32  crc32 u32  payload
 *
 * The CRC covers bytes 4 to 15 and the payload. Values keep the unit, sign and
 * clock of iOS. The reader converts them, so a mistake in the conversion never
 * costs a recording. The Swift side is RideFile.swift; a test compares the two.
 */
export const EXTENSION = "snowride";
export const MAGIC = [0x53, 0x4e, 0x57, 0x52] as const;
export const VERSION = 1;
export const HEADER = 20;
/** A second of data is about 4 kB. Anything larger than this is damage. */
export const MAX_PAYLOAD = 1 << 20;
export const KIND = {
  /** JSON. Written each time the app opens the file. */
  start: 1,
  /** Three i64 in µs: wall clock, uptime (stops in sleep), continuous clock. */
  clock: 2,
  /** i64 wall µs, f64 lat, f64 lon, then f32: accuracy, altitude, vertical
   * accuracy, speed, speed accuracy, course, course accuracy. */
  gps: 3,
  /** i64 uptime µs, f32 kPa, f32 metres since the start. */
  pressure: 4,
  /** i64 uptime µs, then for each sample u32 µs after it and f32 x, y, z in g. */
  acceleration: 5,
  /** The same in rad/s. */
  rotation: 6,
  /** JSON: what happened, for example "stop" or "battery". */
  event: 7,
} as const;
export const SIZE = { gps: 52, pressure: 16, motion: 16 } as const;

const TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes: Uint8Array, from: number, to: number, seed = 0) {
  let c = ~seed;
  for (let i = from; i < to; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

export interface Clock {
  wallUs: number;
  uptimeUs: number;
  continuousUs: number;
}
export interface RawFix {
  wallUs: number;
  lat: number;
  lon: number;
  accuracyM: number;
  altitudeM: number;
  verticalAccuracyM: number;
  /** Unknown when left out. */
  speedMps?: number;
  speedAccuracyMps?: number;
}
export interface RawVector {
  uptimeUs: number;
  x: number;
  y: number;
  z: number;
}
/** Writes the same bytes as the phone, for tests and generated recordings. */
export function chunkWriter() {
  let sequence = 0;
  function chunk(kind: number, payload: Uint8Array): Uint8Array {
    const out = new Uint8Array(HEADER + payload.length),
      view = new DataView(out.buffer);
    out.set(MAGIC);
    out[4] = VERSION;
    out[5] = kind;
    view.setUint32(8, sequence++, true);
    view.setUint32(12, payload.length, true);
    out.set(payload, HEADER);
    view.setUint32(16, crc32(out, HEADER, out.length, crc32(out, 4, 16)), true);
    return out;
  }
  const json = (kind: number, value: object) =>
      chunk(kind, utf8(JSON.stringify(value))),
    i64 = (view: DataView, at: number, value: number) =>
      view.setBigInt64(at, BigInt(Math.round(value)), true);
  const vectors = (kind: number, samples: readonly RawVector[]) => {
    const view = new DataView(new ArrayBuffer(8 + samples.length * 16)),
      base = samples[0]?.uptimeUs ?? 0;
    i64(view, 0, base);
    samples.forEach((s, i) => {
      view.setUint32(8 + i * 16, Math.round(s.uptimeUs - base), true);
      [s.x, s.y, s.z].forEach((v, k) =>
        view.setFloat32(12 + i * 16 + k * 4, v, true),
      );
    });
    return chunk(kind, new Uint8Array(view.buffer));
  };
  return {
    start(value: object) {
      sequence = 0;
      return json(KIND.start, value);
    },
    event: (value: object) => json(KIND.event, value),
    clock(c: Clock) {
      const view = new DataView(new ArrayBuffer(24));
      [c.wallUs, c.uptimeUs, c.continuousUs].forEach((v, i) =>
        i64(view, i * 8, v),
      );
      return chunk(KIND.clock, new Uint8Array(view.buffer));
    },
    gps(fixes: readonly RawFix[]) {
      const view = new DataView(new ArrayBuffer(fixes.length * SIZE.gps));
      fixes.forEach((f, i) => {
        const at = i * SIZE.gps;
        i64(view, at, f.wallUs);
        view.setFloat64(at + 8, f.lat, true);
        view.setFloat64(at + 16, f.lon, true);
        [
          f.accuracyM,
          f.altitudeM,
          f.verticalAccuracyM,
          f.speedMps ?? -1,
          f.speedAccuracyMps ?? -1,
          -1,
          -1,
        ].forEach((v, k) => view.setFloat32(at + 24 + k * 4, v, true));
      });
      return chunk(KIND.gps, new Uint8Array(view.buffer));
    },
    pressure(samples: readonly { uptimeUs: number; kPa: number }[]) {
      const view = new DataView(
        new ArrayBuffer(samples.length * SIZE.pressure),
      );
      samples.forEach((s, i) => {
        i64(view, i * SIZE.pressure, s.uptimeUs);
        view.setFloat32(i * SIZE.pressure + 8, s.kPa, true);
      });
      return chunk(KIND.pressure, new Uint8Array(view.buffer));
    },
    acceleration: (s: readonly RawVector[]) => vectors(KIND.acceleration, s),
    rotation: (s: readonly RawVector[]) => vectors(KIND.rotation, s),
  };
}
/** The app's engine may lack TextDecoder options, and the JSON here is short. */
export function utf8(text: string): Uint8Array {
  const escaped = unescape(encodeURIComponent(text));
  return Uint8Array.from(escaped, (ch) => ch.charCodeAt(0));
}
export function fromUtf8(bytes: Uint8Array): string {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return decodeURIComponent(escape(text));
}
