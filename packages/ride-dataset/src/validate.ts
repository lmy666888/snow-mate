import { nodePlacements } from "@snowmate/sensor-protocol";
import type { SyncPair } from "./align";
import {
  consentStatuses,
  RIDE_DATASET_VERSION,
  RIDE_SCHEMA,
  rideActions,
  riderLevels,
  slopeGrades,
  snowConditions,
  type Ride,
} from "./schema";

/** Anonymous codes only, so that a name cannot end up in the dataset. */
export const RIDER_ID = /^R\d{3,6}$/;
export const ANNOTATOR_ID = /^A\d{3,6}$/;

type Check = (value: unknown, path: string, errors: string[]) => void;
const rule =
  (test: (v: unknown) => boolean, message: string): Check =>
  (v, path, errors) => {
    if (!test(v)) errors.push(`${path}: ${message}`);
  };
const isText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length <= max;
const nullable =
  (check: Check): Check =>
  (v, path, errors) => {
    if (v !== null) check(v, path, errors);
  };
const oneOf = (values: readonly unknown[]) =>
  rule((v) => values.includes(v), `must be one of ${values.join(", ")}`);
const text = (max: number) =>
  rule((v) => isText(v, max) && v.trim() !== "", `must be text up to ${max}`);
const matching = (pattern: RegExp, example: string) =>
  rule((v) => isText(v, 40) && pattern.test(v), `must look like ${example}`);
const time = rule(
  (v) => Number.isSafeInteger(v) && (v as number) >= 0,
  "must be nonnegative integer microseconds",
);
const range = (min: number, max: number) =>
  rule(
    (v) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max,
    `must be ${min} to ${max}`,
  );
const fileName = rule(
  (v) => isText(v, 200) && /^[^/\\]+$/.test(v) && v !== "." && v !== "..",
  "must be a file name without a folder",
);
const day = rule((v) => {
  if (!isText(v, 10) || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const date = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v);
}, "must be a YYYY-MM-DD date");
const list =
  (item: Check, max: number): Check =>
  (v, path, errors) => {
    if (!Array.isArray(v) || v.length > max)
      errors.push(`${path}: must be a list of at most ${max}`);
    else v.forEach((x, i) => item(x, `${path}[${i}]`, errors));
  };
/** Unknown fields are errors: an added name or phone number must not pass. */
const object =
  (fields: Record<string, Check>): Check =>
  (v, path, errors) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      errors.push(`${path || "ride"}: must be an object`);
      return;
    }
    const at = (key: string) => (path ? `${path}.${key}` : key);
    for (const key of Object.keys(v))
      if (!Object.hasOwn(fields, key)) errors.push(`${at(key)}: unknown field`);
    for (const [key, check] of Object.entries(fields))
      check((v as Record<string, unknown>)[key], at(key), errors);
  };

const sync = list(
  object({
    event: oneOf(["start", "end"]),
    knock: oneOf([1, 2, 3]),
    referenceUs: time,
    targetUs: time,
  }),
  6,
);
const ride = object({
  schema: oneOf([RIDE_SCHEMA]),
  version: oneOf([RIDE_DATASET_VERSION]),
  id: text(80),
  origin: oneOf(["synthetic", "real_unverified"]),
  rider: object({
    id: nullable(matching(RIDER_ID, "R001")),
    level: nullable(oneOf(riderLevels)),
  }),
  stance: nullable(oneOf(["Regular", "Goofy"])),
  conditions: object({
    snow: nullable(oneOf(snowConditions)),
    slope: nullable(oneOf(slopeGrades)),
  }),
  equipment: object({
    board: nullable(text(80)),
    boardLengthCm: nullable(range(80, 220)),
    boots: nullable(text(80)),
  }),
  consent: object({
    status: oneOf(consentStatuses),
    recordedOn: nullable(day),
    formVersion: nullable(text(40)),
  }),
  nodes: list(
    object({
      deviceId: text(24),
      logSessionId: text(40),
      logFile: fileName,
      placement: oneOf(nodePlacements),
      nominalHz: range(1, 10_000),
      startUs: time,
      endUs: time,
      sync,
    }),
    8,
  ),
  video: nullable(
    object({
      fileName,
      durationUs: time,
      fps: range(1, 1000),
      sync,
    }),
  ),
  labels: list(
    object({
      id: text(40),
      startUs: time,
      endUs: time,
      action: oneOf(rideActions),
      quality: nullable(oneOf([1, 2, 3, 4, 5])),
      annotator: matching(ANNOTATOR_ID, "A001"),
      alignment: nullable(matching(/^[0-9a-f]{14}$/, "an alignment ID")),
      note: rule((v) => isText(v, 500), "must be text up to 500"),
    }),
    20_000,
  ),
});

function syncErrors(pairs: SyncPair[], path: string): string[] {
  const errors: string[] = [],
    order = (p: SyncPair) => (p.event === "end" ? 3 : 0) + p.knock,
    sorted = [...pairs].sort((a, b) => order(a) - order(b));
  for (let i = 1; i < sorted.length; i++) {
    const [a, b] = [sorted[i - 1], sorted[i]];
    if (order(a) === order(b))
      errors.push(`${path}: ${b.event} knock ${b.knock} appears twice`);
    else if (b.referenceUs <= a.referenceUs || b.targetUs <= a.targetUs)
      errors.push(
        `${path}: ${b.event} knock ${b.knock} must be later than ${a.event} knock ${a.knock} on both clocks`,
      );
  }
  return errors;
}
/** Returns every problem; an empty list means the value is a Ride. Details that
 * are not filled in yet are allowed here, see trainingBlockers. */
export function validateRide(value: unknown): string[] {
  const errors: string[] = [];
  ride(value, "", errors);
  if (errors.length) return errors;
  const r = value as Ride,
    [reference] = r.nodes;
  if (!reference) return ["nodes: at least one is required"];
  if (new Set(r.nodes.map((n) => n.deviceId)).size !== r.nodes.length)
    errors.push("nodes: duplicate deviceId");
  r.nodes.forEach((n, i) => {
    if (n.endUs <= n.startUs) errors.push(`nodes[${i}]: ends before it starts`);
    errors.push(...syncErrors(n.sync, `nodes[${i}].sync`));
  });
  if (reference.sync.length)
    errors.push("nodes[0].sync: the reference node has no mapping to itself");
  if (r.video) errors.push(...syncErrors(r.video.sync, "video.sync"));
  if (
    r.consent.status === "granted" &&
    (!r.consent.recordedOn || !r.consent.formVersion)
  )
    errors.push("consent: granted needs recordedOn and formVersion");
  if (new Set(r.labels.map((l) => l.id)).size !== r.labels.length)
    errors.push("labels: duplicate id");
  r.labels.forEach((l, i) => {
    if (l.endUs <= l.startUs)
      errors.push(`labels[${i}]: ends before it starts`);
    if (l.startUs < reference.startUs || l.endUs > reference.endUs)
      errors.push(`labels[${i}]: outside the recording`);
  });
  // Annotators may disagree with each other, but not with themselves.
  const last = new Map<string, number>();
  for (const l of [...r.labels].sort((a, b) => a.startUs - b.startUs)) {
    const end = last.get(l.annotator);
    if (end !== undefined && l.startUs < end)
      errors.push(`labels: ${l.id} overlaps another label by ${l.annotator}`);
    last.set(l.annotator, Math.max(end ?? 0, l.endUs));
  }
  return errors;
}
export function parseRide(json: string): Ride {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error("Not a JSON file");
  }
  const errors = validateRide(value);
  if (errors.length)
    throw new Error(
      errors.slice(0, 3).join("; ") +
        (errors.length > 3 ? `; and ${errors.length - 3} more` : ""),
    );
  return value as Ride;
}
