/** Turns the generated ski day into the bytes a phone would have written, so
 * that everything after the sensors can be tested. Not exported from the index. */
import { ORIGIN, generateDay, type Step } from "../../ride-track/src/synthetic";
import { localMap } from "../../ride-track/src/geo";
import { chunkWriter, type RawVector } from "./format";
const WALL_US = 1.8e15,
  UPTIME_US = 86_400e6,
  CONTINUOUS_US = 172_800e6,
  /** The generator makes 25 samples a second, the phone 100. */
  REPEAT = 4;
export function writeSyntheticDay(
  steps: readonly Step[],
  seed: number,
  sink: (bytes: Uint8Array) => void,
  /** Seconds in which the app was not running. */
  dead: readonly [number, number][] = [],
  /** Only for tests of the screens: what a file from a phone says of itself. */
  origin = "synthetic",
) {
  const w = chunkWriter(),
    // The first pass gives the slow sensors, the second one streams the motion.
    { input, truth } = generateDay(steps, seed),
    head = {
      schema: "snowmate.recording",
      origin,
      device: "Generated",
    };
  /** From the place before, as the generator knows no speed of the receiver. */
  const speedAt = (i: number) => {
    const a = input.gps[i - 1],
      b = input.gps[i]!;
    if (!a) return {};
    const [x, y] = localMap(a.lat, a.lon).toXY(b.lat, b.lon),
      seconds = (b.timestampUs - a.timestampUs) / 1e6;
    return seconds > 3
      ? {}
      : { speedMps: Math.hypot(x, y) / seconds, speedAccuracyMps: 0.5 };
  };
  const isDead = (s: number) => dead.some(([a, b]) => s >= a && s < b);
  let pushes: RawVector[] = [],
    turns: RawVector[] = [],
    second = 0,
    gps = 0,
    air = 0,
    down = false;
  sink(w.start(head));
  const clock = () =>
    sink(
      w.clock({
        wallUs: WALL_US + second * 1e6,
        uptimeUs: UPTIME_US + second * 1e6,
        continuousUs: CONTINUOUS_US + second * 1e6,
      }),
    );
  clock();
  function flush() {
    second++;
    const end = second * 1e6,
      fixes = [],
      samples = [];
    for (; (input.gps[gps]?.timestampUs ?? Infinity) <= end; gps++)
      fixes.push({ ...input.gps[gps]!, ...speedAt(gps) });
    for (; (input.pressure[air]?.timestampUs ?? Infinity) <= end; air++)
      samples.push(input.pressure[air]!);
    const was = down;
    down = isDead(second);
    if (!down) {
      if (was) sink(w.start({ ...head, resumed: true }));
      clock();
      if (fixes.length)
        sink(
          w.gps(
            fixes.map((f) => ({
              ...f,
              wallUs: WALL_US + f.timestampUs,
              altitudeM: f.altitudeM!,
              verticalAccuracyM: 4,
            })),
          ),
        );
      if (samples.length)
        sink(
          w.pressure(
            samples.map((s) => ({
              uptimeUs: UPTIME_US + s.timestampUs,
              kPa: s.hPa / 10,
            })),
          ),
        );
      if (!was) sink(w.rotation(turns));
      if (!was) sink(w.acceleration(pushes));
    }
    pushes = [];
    turns = [];
  }
  generateDay(steps, seed, {}, ORIGIN, (m) => {
    for (let k = REPEAT - 1; k >= 0; k--) {
      const uptimeUs = UPTIME_US + m.timestampUs - k * 10_000,
        { acceleration: a, angularVelocity: v } = m;
      pushes.push({
        uptimeUs,
        x: -a.x / 9.80665,
        y: -a.y / 9.80665,
        z: -a.z / 9.80665,
      });
      // The gyroscope has its own rhythm, 3 ms off.
      turns.push({ uptimeUs: uptimeUs - 3_000, ...v });
    }
    if (m.timestampUs % 1e6 === 0) flush();
  });
  sink(w.event({ name: "stop" }));
  return { input, truth };
}
