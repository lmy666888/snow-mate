import {
  alignmentId,
  pairKnocks,
  type AccelerationStream,
  type Ride,
} from "../src/index";

export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}
/** Invented motion in true seconds: quiet, three knocks, riding with chatter
 * and single impacts, quiet, three knocks. Not a model of real snow. */
export function syntheticRun(
  seed: number,
  node: {
    offsetUs?: number;
    rate?: number;
    knocks?: number[];
    seconds?: number;
    impacts?: number[];
    chatter?: number;
  } = {},
) {
  const noise = random(seed),
    seconds = node.seconds ?? 60,
    rate = node.rate ?? 1,
    offsetUs = node.offsetUs ?? 0,
    phase = noise() * 0.005,
    first = 5 + noise(),
    last = seconds - 4 + noise(),
    knocks = node.knocks ?? [
      first,
      first + 0.48,
      first + 1.01,
      last,
      last + 0.52,
      last + 1,
    ],
    impacts = node.impacts ?? [20.3, 31.7, 32.9, 41],
    riding = (t: number) => t > 9 && t < seconds - 7,
    timestampUs: number[] = [],
    samples: [number, number, number][] = [];
  for (let k = 0; ; k++) {
    const t = phase + (k * 0.005) / rate;
    if (t >= seconds) break;
    timestampUs.push(Math.round(offsetUs + t * rate * 1e6));
    const n = () => (noise() - 0.5) * (riding(t) ? (node.chatter ?? 6) : 0.1),
      ring = [...knocks, ...impacts].reduce((sum, at) => {
        const dt = t - at;
        return dt < 0 || dt > 0.08
          ? sum
          : sum + 45 * Math.exp(-dt / 0.012) * Math.cos(dt * 700);
      }, 0);
    samples.push([
      n() + (riding(t) ? 4 * Math.sin(t * 2.2) : 0),
      n(),
      9.80665 + n() + ring,
    ]);
  }
  const stream: AccelerationStream = {
    count: samples.length,
    sequence: samples.map((_, i) => i),
    timestampUs,
    acceleration: (i) => samples[i],
  };
  return { stream, knocks, toNodeUs: (t: number) => offsetUs + t * rate * 1e6 };
}
export function sampleRide(): Ride {
  const ride: Ride = {
    schema: "snowmate.ride",
    version: "1.0.0",
    id: "pod-1-0000abcd",
    origin: "synthetic",
    rider: { id: "R001", level: "beginner" },
    stance: "Regular",
    conditions: { snow: "groomed", slope: "green" },
    equipment: { board: "Test board", boardLengthCm: 150, boots: null },
    consent: {
      status: "granted",
      recordedOn: "2026-12-22",
      formVersion: "test-1",
    },
    nodes: [
      {
        deviceId: "pod-1",
        logSessionId: "0000abcd",
        logFile: "LOG00001.SMB",
        placement: "board",
        nominalHz: 200,
        startUs: 0,
        endUs: 60_000_000,
        sync: [],
      },
    ],
    video: {
      fileName: "IMG_0001.MOV",
      durationUs: 58_000_000,
      fps: 30,
      sync: [
        ...pairKnocks("start", [5e6, 5.5e6, 6e6], [3e6, 3.51e6, 4e6]),
        ...pairKnocks("end", [55e6, 55.5e6, 56e6], [53e6, 53.5e6, 54.01e6]),
      ],
    },
    labels: [
      {
        id: "L1",
        startUs: 10_000_000,
        endUs: 12_000_000,
        action: "heel_sideslip",
        quality: 3,
        annotator: "A001",
        alignment: null,
        note: "private remark",
      },
      {
        id: "L2",
        startUs: 12_000_000,
        endUs: 14_000_000,
        action: "toe_sideslip",
        quality: null,
        annotator: "A001",
        alignment: null,
        note: "",
      },
    ],
  };
  for (const label of ride.labels) label.alignment = alignmentId(ride);
  return ride;
}
