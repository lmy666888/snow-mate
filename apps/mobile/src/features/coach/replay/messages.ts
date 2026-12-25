import type { Look } from "@snowmate/ride-track";
/**
 * What the app and the bundled map page may say to each other, as JSON text.
 * Both sides check every message and drop what they do not know.
 */
export const MESSAGE_VERSION = 2;
export const RATES = [1, 2, 4, 8] as const;
export interface Terrain {
  lat: number;
  lon: number;
  cellM: number;
  size: number;
  heights: number[];
}
export interface MapRun {
  number: number;
  color: string;
  best: boolean;
  /** [longitude, latitude, seconds since the start of the run, metres above the
   * sea, 1 while moving and 0 while standing] */
  pieces: [number, number, number, number, 0 | 1][][];
  /** Measured moments in the air, from and to, in seconds. */
  air: [number, number][];
  /** How far the heights can be trusted, 0 to 1. */
  trust: number;
  falls: [number, number][];
}
export type View = "2d" | "3d";
export type Camera = "third" | "first";
export type ToPage =
  | {
      type: "load";
      /** Null builds the land from the runs alone. */
      terrain: Terrain | null;
      /** The same seed gives the same land. */
      seed: number;
      look: Look;
      runs: MapRun[];
      selected: number;
      reduced: boolean;
    }
  | { type: "view"; view: View }
  | { type: "play" }
  | { type: "pause" }
  | { type: "seek"; seconds: number }
  | { type: "rate"; rate: number }
  | { type: "camera"; camera: Camera }
  | { type: "look"; look: Look }
  | { type: "reduced"; reduced: boolean };
export type FromPage =
  | { type: "ready" }
  /** Share of the land around the runs whose height was measured. */
  | { type: "loaded"; measured: number }
  | { type: "failed"; reason: "webgl" | "error" }
  | { type: "arrived"; view: View }
  | { type: "tick"; seconds: number; playing: boolean }
  | { type: "skipped"; seconds: number }
  | { type: "fps"; value: number }
  /** 0 draws everything. Higher levels leave out trees, flakes and shadows. */
  | { type: "quality"; level: number };
type Fields = Record<string, (v: unknown) => boolean>;
const num =
  (min: number, max: number) =>
  (v: unknown): boolean =>
    typeof v === "number" && v >= min && v <= max;
const whole = (min: number, max: number) => (v: unknown) =>
  Number.isInteger(v) && num(min, max)(v);
const bool = (v: unknown) => typeof v === "boolean";
const one = (list: readonly unknown[]) => (v: unknown) => list.includes(v);
const list =
  (check: (v: unknown) => boolean, max: number) =>
  (v: unknown): boolean =>
    Array.isArray(v) && v.length <= max && v.every(check);
const tuple = (checks: ((v: unknown) => boolean)[]) => (v: unknown) =>
  Array.isArray(v) &&
  v.length === checks.length &&
  v.every((x, i) => checks[i]!(x));
/** Exactly these fields, each with a value in range. */
const shape =
  (fields: Fields) =>
  (v: unknown): boolean =>
    typeof v === "object" &&
    v !== null &&
    Object.keys(v).length === Object.keys(fields).length &&
    Object.entries(fields).every(([k, check]) =>
      check((v as Record<string, unknown>)[k]),
    );
const lon = num(-180, 180),
  lat = num(-85, 85),
  DAY = 86_400,
  views = one(["2d", "3d"]),
  looks = one(["dawn", "sunset", "night"]);
const terrain = (v: unknown) =>
  shape({
    lat,
    lon,
    cellM: num(1, 500),
    size: whole(4, 512),
    heights: list(num(-500, 9000), 512 * 512),
  })(v) && (v as Terrain).heights.length === (v as Terrain).size ** 2;
const run = shape({
  number: whole(1, 500),
  color: (v) => typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v),
  best: bool,
  pieces: list(
    list(tuple([lon, lat, num(0, DAY), num(-500, 9000), one([0, 1])]), 90_000),
    500,
  ),
  air: list(tuple([num(0, DAY), num(0, DAY)]), 5000),
  trust: num(0, 1),
  falls: list(tuple([lon, lat]), 100),
});
const TO_PAGE: Record<ToPage["type"], Fields> = {
  load: {
    terrain: (v) => v === null || terrain(v),
    seed: whole(0, 0xffffffff),
    look: looks,
    runs: list(run, 500),
    selected: whole(1, 500),
    reduced: bool,
  },
  view: { view: views },
  play: {},
  pause: {},
  seek: { seconds: num(0, DAY) },
  rate: { rate: one(RATES) },
  camera: { camera: one(["third", "first"]) },
  look: { look: looks },
  reduced: { reduced: bool },
};
const FROM_PAGE: Record<FromPage["type"], Fields> = {
  ready: {},
  loaded: { measured: num(0, 1) },
  failed: { reason: one(["webgl", "error"]) },
  arrived: { view: views },
  tick: { seconds: num(0, DAY), playing: bool },
  skipped: { seconds: num(0, DAY) },
  fps: { value: num(0, 1000) },
  quality: { level: whole(0, 3) },
};
function read<T>(raw: unknown, kinds: Record<string, Fields>): T | null {
  if (typeof raw !== "string" || raw.length > 20_000_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { v, ...message } = value as Record<string, unknown>,
    type = message.type;
  if (
    v !== MESSAGE_VERSION ||
    typeof type !== "string" ||
    !Object.hasOwn(kinds, type)
  )
    return null;
  return shape({ type: one([type]), ...kinds[type] })(message)
    ? (message as T)
    : null;
}
export const readToPage = (raw: unknown) => read<ToPage>(raw, TO_PAGE);
export const readFromPage = (raw: unknown) => read<FromPage>(raw, FROM_PAGE);
export const write = (message: ToPage | FromPage) =>
  JSON.stringify({ v: MESSAGE_VERSION, ...message });
