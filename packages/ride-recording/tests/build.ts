import { chunkWriter, type RawVector } from "../src/format";
import { recordingReader, type Recording } from "../src/read";
export const WALL = 1.8e15,
  UPTIME = 5e9,
  CONTINUOUS = 9e9;
export interface Second {
  /** Seconds since the start on the real clock. */
  at: number;
  /** How far each clock has been moved by then, in µs. */
  wallShift?: number;
  slept?: number;
  rest?: Partial<Record<"gps" | "pressure" | "motion", false>>;
}
/** One second of a phone lying face up and turning slowly to the left. */
export function second(
  w: ReturnType<typeof chunkWriter>,
  { at, wallShift = 0, slept = 0, rest = {} }: Second,
  hz = 100,
): Uint8Array[] {
  const us = at * 1e6,
    uptime = UPTIME + us - slept,
    wall = WALL + us + wallShift,
    out = [
      w.clock({
        wallUs: wall,
        uptimeUs: uptime,
        continuousUs: CONTINUOUS + us,
      }),
    ];
  if (!at) return out;
  if (rest.gps !== false)
    out.push(
      w.gps([
        {
          wallUs: wall - 0.2e6,
          lat: 45 + at * 1e-5,
          lon: -150,
          accuracyM: 4,
          altitudeM: 1500,
          verticalAccuracyM: 3,
        },
      ]),
    );
  if (rest.pressure !== false)
    out.push(w.pressure([{ uptimeUs: uptime - 0.3e6, kPa: 85.5 }]));
  if (rest.motion !== false) {
    const samples = (z: number): RawVector[] =>
      Array.from({ length: hz }, (_, i) => ({
        uptimeUs: uptime - 1e6 + (i * 1e6) / hz,
        x: 0,
        y: 0,
        z,
      }));
    out.push(w.rotation(samples(0.5)), w.acceleration(samples(-1)));
  }
  return out;
}
export const join = (parts: readonly Uint8Array[]) =>
  Uint8Array.from(Buffer.concat(parts));
export function read(bytes: Uint8Array, step = bytes.length): Recording | null {
  const reader = recordingReader();
  for (let i = 0; i < bytes.length; i += step)
    reader.push(bytes.subarray(i, i + step));
  return reader.finish();
}
export const HEAD = { origin: "synthetic", device: "Test" };
