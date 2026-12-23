import copy
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from ride_ml.dataset import ACTIONS, SCHEMA, VERSION, DatasetError, check_ride, load_rides
from ride_ml.smb import STANDARD_GRAVITY
from ride_ml.synthetic import encode_log, training_ride

GOLDEN = json.loads((Path(__file__).parent / "golden/training.json").read_text())
STILL = np.tile([0, 0, STANDARD_GRAVITY], (2000, 1))
END = 1999 * 5000


def log(session=1, **options):
    return encode_log("POD-SYNTH", session, STILL, np.zeros((2000, 3)), **options)


def ride(session=1, rider="R001", annotator="A001", **changes):
    labels = [(0, 5_000_000, "carve_toe", annotator)]
    return {**training_ride(session, rider, "Regular", labels, END), **changes}


class DatasetTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def load(self, *files, logs=None):
        for name, data in ({"a.SMB": log()} if logs is None else logs).items():
            (self.folder / name).write_bytes(data)
        paths = []
        for i, rides in enumerate(files):
            paths.append(self.folder / f"{i}.json")
            paths[-1].write_text(
                json.dumps({"schema": SCHEMA, "version": VERSION, "rides": rides})
            )
        return load_rides(paths, self.folder)

    def refuse(self, reason, *files, **options):
        with self.assertRaisesRegex(DatasetError, reason):
            self.load(*files, **options)

    def test_the_typescript_export_is_accepted(self):
        self.assertEqual(GOLDEN["version"], VERSION)
        self.assertEqual(tuple(GOLDEN["actions"]), ACTIONS)
        check_ride(GOLDEN["ride"])

    def test_logs_are_matched_by_content_not_by_name(self):
        logs = {"SYN00001.SMB": log(session=2), "other.smb": log(session=1)}
        (loaded,) = self.load([ride(session=1)], logs=logs)
        self.assertEqual(loaded.log.header.session_id, "00000001")

    def test_a_damaged_log_is_named_and_macos_companions_are_skipped(self):
        self.load([ride()], logs={"a.SMB": log(), "._a.SMB": b"AppleDouble"})
        self.refuse("bad.SMB: Not a motion log", [ride()], logs={"bad.SMB": b"x" * 512})

    def test_a_log_that_does_not_belong_is_refused(self):
        self.refuse("no log for device POD-SYNTH, session 00000002", [ride(session=2)])
        changed = ride()
        changed["nodes"][0]["endUs"] += 5000
        self.refuse("differ in last sample", [changed])
        self.refuse("differ in origin", [ride(origin="real_unverified")])
        self.refuse(
            "same recording but differ",
            [ride()],
            logs={"a.SMB": log(), "b.SMB": log(lost=[5])},
        )

    def test_an_upside_down_pod_is_refused(self):
        self.refuse("Z up", [ride()], logs={"a.SMB": log(still_z=-1.0)})

    def test_synthetic_and_real_rides_are_never_mixed(self):
        self.refuse("must not be mixed", [ride(), ride(2, origin="real_unverified")])

    def test_unusable_rides_are_refused_again(self):
        base = GOLDEN["ride"]
        cases = {
            "consent": lambda r: r["consent"].update(status="withdrawn"),
            "consent is": lambda r: r["consent"].update(formVersion=None),
            "rider code": lambda r: r["rider"].update(id="Alex"),
            "alignment": lambda r: r["videoAlignment"].update(status="offset_only"),
            "good enough": lambda r: r["videoAlignment"].update(
                warnings=["large_residual"]
            ),
            "unknown action": lambda r: r["labels"][0].update(action="ollie"),
            "outside": lambda r: r["labels"][0].update(endUs=10**12),
            "overlap": lambda r: r["labels"][1].update(startUs=10_500_000),
            "on the board": lambda r: r["nodes"][0].update(placement="waist"),
            "wrong field": lambda r: r.pop("stance"),
        }
        for reason, edit in cases.items():
            changed = copy.deepcopy(base)
            edit(changed)
            with self.subTest(reason), self.assertRaisesRegex(DatasetError, reason):
                check_ride(changed)

    def test_two_annotators_of_one_recording_become_one_ride(self):
        (loaded,) = self.load([ride()], [ride(annotator="A002")])
        self.assertEqual({x.annotator for x in loaded.labels}, {"A001", "A002"})
        self.refuse("labels by A001", [ride()], [ride()])
        self.refuse("about rider", [ride()], [ride(rider="R002", annotator="A002")])


if __name__ == "__main__":
    unittest.main()
