import assert from "node:assert/strict";
import test from "node:test";
import { parseLog } from "@snowmate/motion-log";
import {
  pairKnocks,
  trainingBlockers,
  validateRide,
} from "@snowmate/ride-dataset";
import { belongsTo, newRide, RideEditor } from "../src/ride-editor";
import { rideLog } from "./ride-fixture";

const log = parseLog(new Uint8Array(rideLog()));
const label = (startUs: number, endUs: number) =>
  ({ startUs, endUs, action: "heel_sideslip", annotator: "A001" }) as const;

test("a new ride is valid, keeps its origin and invents nothing", () => {
  const ride = newRide(log, "LOG00001.SMB");
  assert.deepEqual(validateRide(ride), []);
  assert.equal(ride.origin, "synthetic");
  assert.equal(ride.consent.status, "not_recorded");
  assert.deepEqual(ride.rider, { id: null, level: null });
  const real = parseLog(new Uint8Array(rideLog({ real: true })));
  assert.equal(newRide(real, "a.smb").origin, "real_unverified");
  // The same session must not swap a synthetic label for a real one.
  assert.equal(belongsTo(ride, log), true);
  assert.equal(belongsTo(ride, real), false);
});
test("changes can be undone and redone; refused changes leave no trace", () => {
  let saves = 0;
  const editor = new RideEditor(newRide(log, "a.smb"), () => saves++);
  assert.deepEqual(editor.addLabel(label(1e6, 2e6)).errors, []);
  assert.equal(editor.addLabel(label(2e6, 3e6)).id, "L2");
  assert.match(editor.addLabel(label(1.5e6, 2.5e6)).errors.join(), /overlaps/);
  assert.match(editor.addLabel(label(4e6, 9e9)).errors.join(), /outside/);
  assert.equal(saves, 2);
  editor.undo();
  assert.deepEqual(
    editor.ride.labels.map((l) => l.id),
    ["L1"],
  );
  editor.redo();
  assert.equal(editor.ride.labels.length, 2);
  editor.undo();
  editor.change((r) => (r.labels[0].quality = 4));
  assert.equal(editor.canRedo, false);
  editor.undo();
  editor.undo();
  assert.deepEqual(editor.ride, newRide(log, "a.smb"));
  assert.equal(editor.canUndo, false);
});
const review = (editor: RideEditor) =>
  /(\d+) labels? need/.exec(trainingBlockers(editor.ride).join())?.[1] ?? "0";
const align = (editor: RideEditor, shiftUs: number) =>
  editor.change((r) => {
    r.video!.sync = [
      ...pairKnocks("start", [3e6, 3.5e6, 4e6], [1e6, 1.5e6, 2e6]),
      ...pairKnocks("end", [28e6, 28.5e6, 29e6], [26e6, 26.5e6, 27e6]),
    ].map((p) => ({ ...p, targetUs: p.targetUs + shiftUs }));
  });
function alignedEditor() {
  const editor = new RideEditor(newRide(log, "a.smb"));
  editor.change((r) => {
    r.video = { fileName: "a.mov", durationUs: 28e6, fps: 30, sync: [] };
  });
  align(editor, 0);
  return editor;
}
test("a new alignment puts older labels up for review; undo takes it back", () => {
  const editor = alignedEditor();
  editor.addLabel(label(1e6, 2e6));
  editor.addLabel(label(2e6, 3e6));
  assert.equal(review(editor), "0");
  const times = editor.ride.labels.map((l) => [l.startUs, l.endUs]);
  align(editor, 500_000);
  assert.equal(review(editor), "2");
  assert.deepEqual(
    editor.ride.labels.map((l) => [l.startUs, l.endUs]),
    times,
    "labels are never moved",
  );
  editor.undo();
  assert.equal(review(editor), "0");
  editor.redo();
  assert.equal(review(editor), "2");
  // A new label is current; editing an old one does not confirm it.
  editor.addLabel(label(5e6, 6e6));
  editor.change((r) => (r.labels[0].quality = 3));
  assert.equal(review(editor), "2");
  assert.equal(
    new RideEditor(JSON.parse(JSON.stringify(editor.ride))).ride.labels.length,
    3,
  );
});
test("labels are confirmed one by one, and only against an alignment", () => {
  const editor = alignedEditor();
  editor.addLabel(label(1e6, 2e6));
  editor.addLabel(label(2e6, 3e6));
  align(editor, 500_000);
  assert.deepEqual(editor.confirmLabel("L1"), []);
  assert.equal(review(editor), "1");
  editor.undo();
  assert.equal(review(editor), "2");
  editor.change((r) => (r.video!.sync = []));
  assert.match(editor.confirmLabel("L1").join(), /not aligned/);
  // Going back to the very same alignment needs no review.
  align(editor, 0);
  assert.equal(review(editor), "0");
});
test("labels made from the curve need review once a video is aligned", () => {
  const editor = new RideEditor(newRide(log, "a.smb"));
  editor.addLabel(label(1e6, 2e6));
  assert.equal(review(editor), "0");
  editor.change((r) => {
    r.video = { fileName: "a.mov", durationUs: 28e6, fps: 30, sync: [] };
  });
  align(editor, 0);
  assert.equal(review(editor), "1");
  // The same marks on another video are another alignment.
  editor.confirmLabel("L1");
  editor.change((r) => (r.video!.fileName = "b.mov"));
  assert.equal(review(editor), "1");
});
