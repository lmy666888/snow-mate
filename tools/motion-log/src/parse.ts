import {
  nodePlacements,
  type DataOrigin,
  type NodePlacement,
} from "@snowmate/sensor-protocol";

/** Reader for motion log format v1, written by firmware/motion-pod.
 * Specification: docs/hardware-lab/MOTION_LOG_FORMAT.md. Runs in Node and in
 * the browser. Damaged or missing data is reported, never filled in. */
export const BLOCK_SIZE = 512;
const MAGIC = 0x31424d53,
  VERSION = 1,
  PAYLOAD = 40,
  CRC = 508,
  RECORD = 18,
  MAX_RECORDS = Math.floor((CRC - PAYLOAD) / RECORD);
export const STANDARD_GRAVITY = 9.80665;
export type Triple = [number, number, number];
export interface StillWindow {
  still: boolean;
  samples: number;
  /** Raw LSB, as computed by the device. */
  gyroMean: Triple;
  accelMean: Triple;
  gyroStd: Triple;
  accelStd: Triple;
}
export interface LogHeader {
  sessionId: string;
  deviceId: string;
  firmwareVersion: string;
  placement: NodePlacement;
  /** Fixtures made on a PC are synthetic. Sensor logs are never verified. */
  origin: Extract<DataOrigin, "synthetic" | "real_unverified">;
  nominalHz: number;
  accelFsrG: number;
  gyroFsrDps: number;
  calibration: StillWindow;
}
export const eventNames = {
  1: "fifo_gap",
  2: "invalid_frame",
  3: "sd_write_error",
  4: "sd_recovered",
  5: "imu_read_error",
  6: "interrupt_missed",
} as const;
export interface LogEvent {
  name: (typeof eventNames)[keyof typeof eventNames] | "unknown";
  code: number;
  sequence: number;
  mcuUs: number;
  value: number;
}
export interface LogTotals {
  samples: number;
  missing: number;
  fifoGaps: number;
  sdErrors: number;
  imuErrors: number;
  interruptsMissed: number;
  maxSdWriteUs: number;
  maxQueuedBlocks: number;
  reason: "button" | "imu_failure" | "unknown";
}
export interface ParsedLog {
  header: LogHeader;
  count: number;
  sequence: Uint32Array;
  /** Unwrapped microseconds on the IMU's clock. */
  timestampUs: Float64Array;
  /** ax, ay, az, gx, gy, gz per sample, raw LSB. */
  raw: Int16Array;
  temperature: Int8Array;
  /** Pairs of sample sequence and MCU crystal time. */
  anchors: { sequence: number; mcuUs: number }[];
  events: LogEvent[];
  /** Null when the recording did not end normally, e.g. after a power cut. */
  totals: LogTotals | null;
  damage: {
    corruptBlocks: number[];
    /** Bytes after the last complete block. */
    trailingBytes: number;
    /** Block numbers that never appeared in the file. */
    missingBlocks: number;
  };
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++)
    n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

function text(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
}
function parseHeader(view: DataView, bytes: Uint8Array): LogHeader {
  const at = PAYLOAD,
    triple = (group: number): Triple => {
      const f = (axis: number) =>
        view.getFloat32(at + 12 + (group * 3 + axis) * 4, true);
      return [f(0), f(1), f(2)];
    },
    placement = nodePlacements[view.getUint8(at)],
    source = view.getUint8(at + 1),
    deviceId = text(bytes.subarray(at + 60, at + 84)),
    nominalHz = view.getUint16(at + 2, true),
    accelFsrG = view.getUint16(at + 4, true),
    gyroFsrDps = view.getUint16(at + 6, true);
  if (!placement) throw new Error("Header: unknown placement");
  if (source > 1) throw new Error("Header: unknown data source");
  if (!deviceId || !nominalHz || !accelFsrG || !gyroFsrDps)
    throw new Error("Header: missing device or sensor settings");
  return {
    sessionId: view.getUint32(8, true).toString(16).padStart(8, "0"),
    deviceId,
    firmwareVersion: text(bytes.subarray(at + 84, at + 108)),
    placement,
    origin: source === 0 ? "real_unverified" : "synthetic",
    nominalHz,
    accelFsrG,
    gyroFsrDps,
    calibration: {
      still: view.getUint8(at + 8) === 1,
      samples: view.getUint16(at + 10, true),
      gyroMean: triple(0),
      accelMean: triple(1),
      gyroStd: triple(2),
      accelStd: triple(3),
    },
  };
}

export function parseLog(bytes: Uint8Array): ParsedLog {
  const blocks = Math.floor(bytes.length / BLOCK_SIZE),
    capacity = blocks * MAX_RECORDS,
    sequence = new Uint32Array(capacity),
    timestampUs = new Float64Array(capacity),
    raw = new Int16Array(capacity * 6),
    temperature = new Int8Array(capacity),
    anchors: ParsedLog["anchors"] = [],
    events: LogEvent[] = [],
    corruptBlocks: number[] = [];
  let header: LogHeader | null = null,
    session = 0,
    totals: LogTotals | null = null,
    count = 0,
    lastIndex = -1,
    seenBlocks = 0,
    lastLow = 0;
  for (let i = 0; i < blocks; i++) {
    const block = bytes.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE),
      view = new DataView(block.buffer, block.byteOffset, BLOCK_SIZE),
      u32 = (offset: number) => view.getUint32(offset, true),
      intact = u32(0) === MAGIC && u32(CRC) === crc32(block.subarray(0, CRC));
    if (!header) {
      // Units, ranges and origin come from the header; never guess them.
      if (!intact)
        throw new Error("Not a motion log, or its header is damaged");
      if (block[4] !== VERSION)
        throw new Error(`Unsupported motion log version ${block[4]}`);
      if (block[5] !== 0) throw new Error("The first block is not a header");
      header = parseHeader(view, block);
      session = u32(8);
      lastIndex = u32(12);
      seenBlocks = 1;
      continue;
    }
    // Block numbers must advance, so stale or repeated blocks are rejected.
    if (
      !intact ||
      block[4] !== VERSION ||
      u32(8) !== session ||
      u32(12) <= lastIndex ||
      totals
    ) {
      corruptBlocks.push(i);
      continue;
    }
    const mcuUs = Number(view.getBigUint64(24, true)),
      type = block[5];
    if (type === 1) {
      const n = view.getUint16(6, true),
        first = u32(16);
      if (n < 1 || n > MAX_RECORDS || (count && first <= sequence[count - 1])) {
        corruptBlocks.push(i);
        continue;
      }
      for (let k = 0; k < n; k++) {
        const at = PAYLOAD + k * RECORD,
          low = u32(at);
        sequence[count] = first + k;
        // The stored time is the low 32 bits; a gap is always shorter than a wrap.
        timestampUs[count] = count
          ? timestampUs[count - 1] + ((low - lastLow) >>> 0)
          : low;
        lastLow = low;
        for (let v = 0; v < 6; v++)
          raw[count * 6 + v] = view.getInt16(at + 4 + v * 2, true);
        temperature[count] = view.getInt8(at + 16);
        count++;
      }
      const anchor = u32(20);
      if (anchor > (anchors.at(-1)?.sequence ?? -1))
        anchors.push({ sequence: anchor, mcuUs });
    } else if (type === 2) {
      const code = view.getUint16(PAYLOAD, true);
      events.push({
        name: eventNames[code as keyof typeof eventNames] ?? "unknown",
        code,
        sequence: u32(16),
        mcuUs,
        value: u32(PAYLOAD + 4),
      });
    } else if (type === 3) {
      const value = (k: number) => u32(PAYLOAD + k * 4);
      totals = {
        samples: value(0),
        missing: value(1),
        fifoGaps: value(2),
        sdErrors: value(3),
        imuErrors: value(4),
        interruptsMissed: value(5),
        maxSdWriteUs: value(6),
        maxQueuedBlocks: view.getUint16(PAYLOAD + 28, true),
        reason:
          (["button", "imu_failure"] as const)[view.getUint8(PAYLOAD + 30)] ??
          "unknown",
      };
    } else {
      corruptBlocks.push(i);
      continue;
    }
    lastIndex = u32(12);
    seenBlocks++;
  }
  if (!header) throw new Error("Not a motion log: shorter than one block");
  return {
    header,
    count,
    sequence: sequence.slice(0, count),
    timestampUs: timestampUs.slice(0, count),
    raw: raw.slice(0, count * 6),
    temperature: temperature.slice(0, count),
    anchors,
    events,
    totals,
    damage: {
      corruptBlocks,
      trailingBytes: bytes.length - blocks * BLOCK_SIZE,
      missingBlocks: lastIndex + 1 - seenBlocks,
    },
  };
}

export function accelerationAt(log: ParsedLog, i: number): Triple {
  const k = (log.header.accelFsrG * STANDARD_GRAVITY) / 32768,
    v = (axis: number) => log.raw[i * 6 + axis] * k;
  return [v(0), v(1), v(2)];
}
export function angularVelocityAt(log: ParsedLog, i: number): Triple {
  const k = ((log.header.gyroFsrDps / 32768) * Math.PI) / 180,
    v = (axis: number) => log.raw[i * 6 + 3 + axis] * k;
  return [v(0), v(1), v(2)];
}
export const temperatureAt = (log: ParsedLog, i: number) =>
  25 + log.temperature[i] / 2;
