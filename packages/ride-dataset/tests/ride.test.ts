import assert from "node:assert/strict";
import test from "node:test";
import {
  exportForTraining,
  pairKnocks,
  parseRide,
  rideActions,
  trainingBlockers,
  validateRide,
  type Ride,
  type SyncPair,
} from "../src/index";
import { sampleRide } from "./synthetic";

const changed = (edit: (ride: any) => void): Ride => {
  const ride = structuredClone(sampleRide());
  edit(ride);
  return ride;
};
test("a complete ride is valid and survives JSON", () => {
  assert.deepEqual(validateRide(sampleRide()), []);
  assert.deepEqual(parseRide(JSON.stringify(sampleRide())), sampleRide());
  assert.equal(rideActions.length, 14);
});
test("details may be missing while annotating", () => {
  const draft = changed((r) => {
    r.rider = { id: null, level: null };
    r.stance = r.video = r.conditions.snow = r.conditions.slope = null;
    r.consent = { status: "not_recorded", recordedOn: null, formVersion: null };
    r.labels = [];
  });
  assert.deepEqual(validateRide(draft), []);
});
const invalid: [string, (r: any) => void, RegExp][] = [
  ["another version", (r) => (r.version = "2.0.0"), /^version/],
  [
    "a rider name",
    (r) => (r.rider.id = "Alex"),
    /^rider\.id: must look like R001/,
  ],
  [
    "an extra field",
    (r) => (r.rider.phone = "1"),
    /^rider\.phone: unknown field/,
  ],
  [
    "an annotator name",
    (r) => (r.labels[0].annotator = "Coach Li"),
    /annotator/,
  ],
  ["verified origin", (r) => (r.origin = "real_verified"), /^origin/],
  ["a folder path", (r) => (r.video.fileName = "/Users/x/a.mov"), /fileName/],
  ["consent without a form", (r) => (r.consent.formVersion = null), /^consent/],
  [
    "an impossible date",
    (r) => (r.consent.recordedOn = "2026-02-30"),
    /recordedOn/,
  ],
  ["an unknown action", (r) => (r.labels[0].action = "ollie"), /action/],
  ["quality 6", (r) => (r.labels[0].quality = 6), /quality/],
  ["fractional time", (r) => (r.labels[0].startUs = 1.5), /startUs/],
  ["a reversed label", (r) => (r.labels[0].endUs = 1), /ends before/],
  ["a label past the end", (r) => (r.labels[1].endUs = 9e7), /outside/],
  ["overlapping labels", (r) => (r.labels[1].startUs = 11e6), /overlaps/],
  ["duplicate label ids", (r) => (r.labels[1].id = "L1"), /duplicate id/],
  ["knocks in the wrong order", (r) => (r.video.sync[1].targetUs = 1), /later/],
  ["no node", (r) => (r.nodes = []), /at least one/],
];
test("invalid rides are refused with the reason", () => {
  for (const [name, edit, reason] of invalid)
    assert.match(validateRide(changed(edit)).join("\n"), reason, name);
  assert.throws(() => parseRide("{"), /Not a JSON file/);
  for (const value of [null, [], 3]) assert.ok(validateRide(value).length);
});
test("two annotators may label the same moment", () => {
  const ride = changed((r) => {
    r.labels[1].annotator = "A002";
    r.labels[1].startUs = 10e6;
  });
  assert.deepEqual(validateRide(ride), []);
});
test("no ride is exported for training without recorded consent", () => {
  const good = sampleRide();
  for (const status of ["not_recorded", "withdrawn"]) {
    const ride = changed((r) => (r.consent.status = status));
    assert.deepEqual(validateRide(ride), []);
    assert.match(trainingBlockers(ride).join(), /consent/);
    // One such ride stops the whole file; it is not silently left out.
    assert.throws(() => exportForTraining([good, ride]), /consent/);
  }
  assert.throws(() => exportForTraining([changed((r) => delete r.consent)]));
});
test("training export needs a rider, labels and an aligned video", () => {
  const cases: [(r: any) => void, RegExp][] = [
    [(r) => (r.rider.id = null), /rider ID/],
    [(r) => (r.labels = []), /no labels/],
    [(r) => (r.video.sync = []), /not aligned/],
    [
      (r) => r.nodes.push({ ...r.nodes[0], deviceId: "pod-2" }),
      /pod-2: not aligned/,
    ],
  ];
  for (const [edit, reason] of cases)
    assert.throws(() => exportForTraining([changed(edit)]), reason);
});
test("training export leaves out notes and the video name", () => {
  const out = exportForTraining([sampleRide()]),
    json = JSON.stringify(out);
  assert.equal(out.rides[0].labels.length, 2);
  assert.equal(out.rides[0].videoAlignment!.status, "offset_and_drift");
  assert.doesNotMatch(json, /private remark|IMG_0001|"note"/);
});
/** Knock times in seconds, seen by a clock that runs 1% slow against the pod. */
const START = [5, 5.5, 6],
  END = [55, 55.5, 56];
const seen = (
  event: "start" | "end",
  at: number[],
  count: number,
  errorUs = 0,
) =>
  pairKnocks(
    event,
    at.slice(0, count).map((s) => s * 1.01e6),
    // The error is on the last mark only.
    at.map((s, i) => s * 1e6 + (i === count - 1 ? errorUs : 0)),
  );
const alignments: [string, SyncPair[], RegExp | null][] = [
  ["start only", seen("start", START, 3), /start and the end/],
  ["end only", seen("end", END, 3), /start and the end/],
  [
    "one knock each",
    [...seen("start", START, 1), ...seen("end", END, 1)],
    /at least two/,
  ],
  [
    "one knock at the end",
    [...seen("start", START, 3), ...seen("end", END, 1)],
    /at least two/,
  ],
  ["all six", [...seen("start", START, 3), ...seen("end", END, 3)], null],
];
test("training export needs both ends aligned and residuals that mean something", () => {
  for (const [name, sync, reason] of alignments) {
    const ride = changed((r) => (r.video.sync = sync));
    assert.deepEqual(validateRide(ride), [], name);
    const video = trainingBlockers(ride).filter((b) => b.startsWith("video"));
    if (reason) assert.match(video.join(), reason, name);
    else assert.deepEqual(video, [], name);
  }
});
test("a video may be off by one frame, a node by 10 ms", () => {
  const sync = (errorUs: number) => [
      ...seen("start", START, 3),
      ...seen("end", END, 3, errorUs),
    ],
    blockers = (edit: (r: any) => void) =>
      trainingBlockers(changed(edit)).join();
  // About two thirds of one wrong mark remains as its residual.
  assert.doesNotMatch(
    blockers((r) => (r.video.sync = sync(45_000))),
    /residual/,
  );
  assert.match(
    blockers((r) => (r.video.sync = sync(60_000))),
    /^video: .*residual/,
  );
  const node = (errorUs: number) => (r: any) =>
    r.nodes.push({ ...r.nodes[0], deviceId: "pod-2", sync: sync(errorUs) });
  assert.doesNotMatch(blockers(node(12_000)), /pod-2/);
  assert.match(blockers(node(20_000)), /node pod-2: .*residual/);
  const partial = (sync: SyncPair[]) => (r: any) =>
    r.nodes.push({ ...r.nodes[0], deviceId: "pod-2", sync });
  for (const [name, pairs, reason] of alignments)
    if (reason) assert.match(blockers(partial(pairs)), /node pod-2: /, name);
});
