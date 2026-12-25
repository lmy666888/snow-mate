import { motionReducer, type RideInput } from "@snowmate/ride-track";
import type { DataOrigin } from "@snowmate/sensor-protocol";
import { sessionClock } from "./clock";
import { curveBuilder, type Curves } from "./curves";
import {
  HEADER,
  KIND,
  MAGIC,
  MAX_PAYLOAD,
  SIZE,
  VERSION,
  crc32,
  fromUtf8,
} from "./format";
import { streamHealth, type Span, type Stream } from "./health";
/** Core Motion counts in g and points down at rest; the app counts specific
 * force in m/s², which points up at rest. */
export const acceleration = (g: number) => -g * 9.80665;
/** Core Motion counts in kPa. */
export const pressure = (kPa: number) => kPa * 10;
const LIMIT_US = { gps: 5e6, pressure: 5e6, motion: 0.5e6, clock: 5e6 };
/** A turning rate this far from an acceleration still belongs to it. */
const PAIR_US = 20_000;
/** Data kept while waiting for the first readable clock: about a minute. */
const EARLY_BYTES = 1 << 18;
/** A fix older than this was cached before the recording began. */
const CACHED_US = 5e6;

export interface RecordingEvent {
  /** Session time. */
  timestampUs: number;
  name: string;
  detail: Record<string, unknown>;
}
export interface Recording {
  input: RideInput;
  /** Wall clock at the start, in ms. */
  startedAtMs: number;
  durationUs: number;
  device: string;
  /** False when the app or the phone went down before Stop. */
  stopped: boolean;
  streams: Record<"gps" | "pressure" | "acceleration" | "rotation", Stream>;
  /** Times in which nothing at all was recorded. */
  interruptions: Span[];
  events: RecordingEvent[];
  curves: Curves;
  /** The beginning of the file was unreadable. Where the recording comes from
   * and which phone made it may then be unknown. */
  damagedStart: boolean;
  /** Broken bytes that were skipped, and chunks known to be missing. */
  damagedBytes: number;
  missingChunks: number;
}
/**
 * Reads a recording piece by piece, so that a whole day never has to fit in
 * memory. Damage costs the damaged chunk only: reading goes on at the next one.
 */
export function recordingReader() {
  const clock = sessionClock(),
    reducer = motionReducer(),
    curves = curveBuilder(),
    gps: RideInput["gps"][number][] = [],
    air: RideInput["pressure"][number][] = [],
    events: RecordingEvent[] = [],
    interruptions: Span[] = [],
    health = {
      gps: streamHealth(LIMIT_US.gps),
      pressure: streamHealth(LIMIT_US.pressure),
      acceleration: streamHealth(LIMIT_US.motion),
      rotation: streamHealth(LIMIT_US.motion),
    };
  let rest = new Uint8Array(0),
    origin: DataOrigin | null = null,
    device = "",
    startedAtMs = 0,
    now = 0,
    clocks = 0,
    stopped = false,
    expected = 0,
    damagedBytes = 0,
    missingChunks = 0,
    damagedStart = false,
    chunks = 0,
    /** Data before the first readable clock, when the beginning is damaged. */
    early: { kind: number; bytes: Uint8Array }[] = [],
    earlyBytes = 0;
  /** Seven numbers a sample, reused: hundreds of samples a second for hours. */
  let turns: number[] = [],
    pushes: number[] = [];
  const lastUs = { gps: -1, pressure: -1, acceleration: -1, rotation: -1 };
  const sample = {
    timestampUs: 0,
    acceleration: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
  };
  /** Drops what lies before the start or goes back, such as a cached fix. */
  const accept = (key: keyof typeof lastUs, us: number) => {
    if (!(us >= 0) || us <= lastUs[key]) return false;
    lastUs[key] = us;
    health[key].add(us);
    return true;
  };
  /** The two sensors have their own rhythm: each push takes the nearest turn. */
  function pair() {
    let k = 0;
    for (let i = 0; i < pushes.length; i += 4) {
      const t = pushes[i]!;
      while (
        k + 4 < turns.length &&
        Math.abs(turns[k + 4]! - t) <= Math.abs(turns[k]! - t)
      )
        k += 4;
      if (k >= turns.length || Math.abs(turns[k]! - t) > PAIR_US) continue;
      sample.timestampUs = t;
      const { acceleration: a, angularVelocity: w } = sample;
      a.x = pushes[i + 1]!;
      a.y = pushes[i + 2]!;
      a.z = pushes[i + 3]!;
      w.x = turns[k + 1]!;
      w.y = turns[k + 2]!;
      w.z = turns[k + 3]!;
      reducer.add(sample);
    }
    pushes = [];
    // The last turn may be the nearest one for the next push.
    turns = turns.slice(-4);
  }
  const i64 = (view: DataView, at: number) =>
    view.getUint32(at, true) + view.getInt32(at + 4, true) * 4294967296;
  function vectors(
    view: DataView,
    key: "acceleration" | "rotation",
    into: number[],
    unit: (v: number) => number,
  ) {
    const from = i64(view, 0);
    for (let at = 8; at + SIZE.motion <= view.byteLength; at += SIZE.motion) {
      const t = Math.round(clock.fromUptime(from + view.getUint32(at, true)));
      if (!accept(key, t)) continue;
      const x = view.getFloat32(at + 4, true),
        y = view.getFloat32(at + 8, true),
        z = view.getFloat32(at + 12, true);
      curves.motion(key === "acceleration" ? "push" : "turn", t, x, y, z);
      into.push(t, unit(x), unit(y), unit(z));
    }
  }
  /** How long before this clock the kept data begins. */
  function lead(uptimeUs: number, wallUs: number) {
    let us = 0;
    for (const { kind, bytes } of early) {
      if (bytes.length < 8) continue;
      const first = i64(
          new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          0,
        ),
        before = (kind === KIND.gps ? wallUs : uptimeUs) - first;
      if (kind !== KIND.gps || before <= CACHED_US) us = Math.max(us, before);
    }
    return us;
  }
  function take(kind: number, bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (kind === KIND.start) {
      const head = object(bytes);
      origin ??= known(head.origin);
      device ||= [head.device, head.os].filter(Boolean).join(" · ");
      stopped = false;
      clock.restart();
    } else if (kind === KIND.clock && bytes.length === 24) {
      pair();
      const wallUs = i64(view, 0),
        uptimeUs = i64(view, 8),
        leadUs = clocks ? 0 : lead(uptimeUs, wallUs),
        next = clock.mark(
          { wallUs, uptimeUs, continuousUs: i64(view, 16) },
          leadUs,
        );
      if (!clocks++) {
        startedAtMs = (wallUs - leadUs) / 1000;
        const waiting = early;
        early = [];
        for (const e of waiting) take(e.kind, e.bytes);
      } else if (next - now > LIMIT_US.clock)
        interruptions.push({ startUs: now, endUs: next });
      now = Math.max(now, next);
    } else if (!clocks) {
      // In a whole file the clock comes first, so a clock has been lost.
      if (kind === KIND.clock || kind === KIND.event) return;
      damagedStart = true;
      earlyBytes += bytes.length;
      if (earlyBytes <= EARLY_BYTES) early.push({ kind, bytes: bytes.slice() });
    } else if (kind === KIND.gps)
      for (let at = 0; at + SIZE.gps <= view.byteLength; at += SIZE.gps) {
        const accuracyM = view.getFloat32(at + 24, true),
          t = Math.round(clock.fromWall(i64(view, at)));
        // iOS marks an unknown value with a negative accuracy.
        if (accuracyM > 0 && accept("gps", t)) {
          curves.fix(
            t,
            accuracyM,
            view.getFloat32(at + 36, true),
            view.getFloat32(at + 40, true),
          );
          gps.push({
            timestampUs: t,
            lat: view.getFloat64(at + 8, true),
            lon: view.getFloat64(at + 16, true),
            accuracyM,
            altitudeM:
              view.getFloat32(at + 32, true) > 0
                ? view.getFloat32(at + 28, true)
                : null,
          });
        }
      }
    else if (kind === KIND.pressure)
      for (
        let at = 0;
        at + SIZE.pressure <= view.byteLength;
        at += SIZE.pressure
      ) {
        const t = Math.round(clock.fromUptime(i64(view, at)));
        if (accept("pressure", t))
          air.push({
            timestampUs: t,
            hPa: pressure(view.getFloat32(at + 8, true)),
          });
      }
    else if (kind === KIND.rotation && bytes.length >= 8)
      vectors(view, "rotation", turns, (v) => v);
    else if (kind === KIND.acceleration && bytes.length >= 8)
      vectors(view, "acceleration", pushes, acceleration);
    else if (kind === KIND.event) {
      const { name, ...detail } = object(bytes);
      if (name === "stop") stopped = true;
      if (events.length < 2000)
        events.push({ timestampUs: now, name: String(name), detail });
    }
  }
  /** Reads what is complete. At the end of the file nothing more will come. */
  function parse(end: boolean) {
    let at = 0;
    const view = new DataView(rest.buffer, rest.byteOffset, rest.byteLength);
    while (at + HEADER <= rest.length) {
      const length = view.getUint32(at + 12, true),
        whole = at + HEADER + length;
      const plausible =
        MAGIC.every((b, i) => rest[at + i] === b) && length <= MAX_PAYLOAD;
      if (plausible && whole > rest.length && !end) break;
      if (
        plausible &&
        whole <= rest.length &&
        crc32(rest, at + HEADER, whole, crc32(rest, at + 4, at + 16)) ===
          view.getUint32(at + 16, true)
      ) {
        const kind = rest[at + 5]!,
          sequence = view.getUint32(at + 8, true);
        // Every file begins with a start chunk.
        if (!chunks++ && (at + damagedBytes > 0 || kind !== KIND.start))
          damagedStart = true;
        if (kind === KIND.start) expected = sequence;
        missingChunks += Math.max(0, sequence - expected);
        expected = sequence + 1;
        // A newer minor use of a kind is unknown here, but not damage.
        if (rest[at + 4] === VERSION)
          take(kind, rest.subarray(at + HEADER, whole));
        at = whole;
      } else {
        at++;
        damagedBytes++;
      }
    }
    if (end) damagedBytes += rest.length - at;
    rest = end ? new Uint8Array(0) : rest.slice(at);
  }
  return {
    push(bytes: Uint8Array) {
      const joined = new Uint8Array(rest.length + bytes.length);
      joined.set(rest);
      joined.set(bytes, rest.length);
      rest = joined;
      parse(false);
    },
    /** Null when the bytes hold no readable recording at all. */
    finish(): Recording | null {
      parse(true);
      pair();
      const measured = Object.values(lastUs).some((us) => us >= 0);
      // Without the start chunk, a clock and data prove that it is a recording.
      if (!clocks || (origin === null && !measured)) return null;
      return {
        input: {
          origin: origin ?? known(null),
          gps,
          pressure: air,
          motion: reducer.finish(),
        },
        curves: curves.finish({ gps, pressure: air }),
        startedAtMs,
        durationUs: now,
        device,
        stopped,
        streams: {
          gps: health.gps.finish(now),
          pressure: health.pressure.finish(now),
          acceleration: health.acceleration.finish(now),
          rotation: health.rotation.finish(now),
        },
        interruptions,
        events,
        damagedStart,
        damagedBytes,
        missingChunks,
      };
    },
  };
}
function object(bytes: Uint8Array): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(fromUtf8(bytes));
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
/** Anything not marked as generated counts as a real, unchecked recording. */
const known = (value: unknown): DataOrigin =>
  value === "synthetic" ? "synthetic" : "real_unverified";
