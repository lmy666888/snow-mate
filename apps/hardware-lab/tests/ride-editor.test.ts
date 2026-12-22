import assert from "node:assert/strict";
import test from "node:test";
import { parseLog } from "@snowmate/motion-log";
import { validateRide } from "@snowmate/ride-dataset";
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
