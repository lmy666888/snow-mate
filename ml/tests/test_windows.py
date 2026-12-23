import unittest

import numpy as np

from ride_ml.dataset import Label, Ride
from ride_ml.features import NAMES, dominant_hz, extract, toe_side_right
from ride_ml.smb import STANDARD_GRAVITY, parse_log
from ride_ml.synthetic import encode_log
from ride_ml.windows import cut, segments

S = 1_000_000


def ride(labels, seconds=10, lost=(), stance="Regular", motion=None):
    n = seconds * 200
    a, g = motion or (np.tile([0, 0, STANDARD_GRAVITY], (n, 1)), np.zeros((n, 3)))
    data = encode_log("POD-SYNTH", 1, a, g, lost)
    labels = tuple(Label(*x) for x in labels)
    return Ride("ride", "synthetic", "R001", stance, parse_log(data), labels)


class WindowTest(unittest.TestCase):
    def test_windows_never_cross_lost_samples(self):
        for lost in ([1000], range(1000, 1300), [300, 301, 900, 1500]):
            r = ride([(0, 10 * S, "carve_toe", "A001")], lost=lost)
            windows, _ = cut(r)
            self.assertTrue(windows)
            for w in windows:
                rows = r.log.sequence[w.first : w.last]
                self.assertEqual(len(rows), 200)
                self.assertTrue((np.diff(rows) == 1).all())
        self.assertEqual(len(segments(ride([], lost=[1000]).log)), 2)

    def test_default_and_custom_sizes(self):
        r = ride([(0, 10 * S, "carve_toe", "A001")])
        self.assertEqual(len(cut(r)[0]), 19)
        windows, _ = cut(r, window_s=2, step_s=1)
        self.assertEqual(len(windows), 9)
        self.assertEqual(windows[0].last - windows[0].first, 400)
        with self.assertRaises(ValueError):
            cut(r, step_s=0)

    def test_a_label_must_cover_80_percent(self):
        self.assertEqual(len(cut(ride([(0, 800_000, "fall", "A001")]))[0]), 1)
        self.assertEqual(len(cut(ride([(0, 799_000, "fall", "A001")]))[0]), 0)
        # Two halves of one action are two movements, not one.
        halves = [(0, S // 2, "carve_toe", "A001"), (S // 2, S, "carve_toe", "A001")]
        self.assertEqual(cut(ride(halves, seconds=1))[0], [])

    def test_unlabelled_time_is_dropped_not_called_other(self):
        windows, counts = cut(ride([(0, 2 * S, "other", "A001")]))
        self.assertEqual([w.start_us for w in windows], [0, S // 2, S])
        self.assertEqual((counts.used, counts.unlabelled), (3, 16))

    def test_disagreements_are_left_out_and_counted(self):
        labels = [
            (0, 10 * S, "carve_toe", "A001"),
            (0, 5 * S, "carve_toe", "A002"),
            (5 * S, 7 * S, "linked_turn_toe", "A002"),
        ]
        windows, counts = cut(ride(labels), step_s=1)
        self.assertEqual(
            [w.start_us // S for w in windows], [0, 1, 2, 3, 4, 7, 8, 9]
        )
        self.assertEqual(counts.disagreement, 2)
        # Seven windows were judged twice; nobody else saw the last three.
        self.assertEqual((counts.judged_by_several, counts.agreed), (7, 5))
        self.assertAlmostEqual(counts.agreement, 5 / 7)

    def test_a_different_boundary_is_a_disagreement(self):
        labels = [
            (0, 2 * S, "carve_toe", "A001"),
            (0, S // 2, "carve_toe", "A002"),
            (S // 2, 2 * S, "fall", "A002"),
        ]
        windows, counts = cut(ride(labels, seconds=2), step_s=1)
        self.assertEqual((windows, counts.disagreement), ([], 2))
        self.assertIsNone(cut(ride([]))[1].agreement)


class FeatureTest(unittest.TestCase):
    def test_a_mirrored_goofy_ride_has_the_features_of_a_regular_one(self):
        rng = np.random.default_rng(3)
        a = rng.normal([0.5, -3, 9.8], 1, (2000, 3))
        g = rng.normal([0.4, 0.2, -0.7], 0.5, (2000, 3))
        labels = [(0, 10 * S, "carve_toe", "A001")]
        # Seen in a mirror along the board: Y flips, and so does rotation
        # about X and Z.
        mirrored = (a * [1, -1, 1], g * [-1, 1, -1])
        rows = []
        for stance, motion in (("Regular", (a, g)), ("Goofy", mirrored)):
            r = ride(labels, stance=stance, motion=motion)
            rows.append(extract(r, cut(r)[0]))
        np.testing.assert_allclose(rows[0], rows[1], atol=1e-9)
        # Without the correction the same movement looks different.
        r = ride(labels, stance="Regular", motion=mirrored)
        side = NAMES.index("ay_mean")
        self.assertTrue((extract(r, cut(r)[0])[:, side] > 0).all())
        self.assertTrue((rows[0][:, side] < 0).all())

    def test_leaning_on_the_toe_edge_points_the_same_way_for_both(self):
        # Resting on the toe edge, gravity's reaction points away from it.
        tilt = np.radians(20)
        regular = np.array([[0, np.sin(tilt), np.cos(tilt)]])
        goofy = np.array([[0, -np.sin(tilt), np.cos(tilt)]])
        zero = np.zeros((1, 3))
        np.testing.assert_array_equal(
            toe_side_right(regular, zero, "Regular")[0],
            toe_side_right(goofy, zero, "Goofy")[0],
        )
        with self.assertRaises(ValueError):
            toe_side_right(regular, zero, "Switch")

    def test_known_signal(self):
        t = np.arange(200) / 200
        self.assertEqual(dominant_hz(np.sin(2 * np.pi * 7 * t) + 5, 5000), 7)
        self.assertEqual(dominant_hz(np.full(200, 9.8), 5000), 0)
        a = np.column_stack([2 * np.sin(2 * np.pi * 5 * t), 0 * t, 0 * t + 9.8])
        r = ride([(0, S, "fall", "A001")], 1, motion=(a, np.zeros((200, 3))))
        row = dict(zip(NAMES, extract(r, cut(r)[0])[0]))
        self.assertAlmostEqual(row["ax_mean"], 0, places=2)
        self.assertAlmostEqual(row["ax_std"], 2**0.5, places=2)
        self.assertAlmostEqual(row["ax_range"], 4, places=2)
        self.assertAlmostEqual(row["ax_energy"], 2, places=2)
        self.assertEqual(row["ax_dominant_hz"], 5)
        self.assertEqual(row["g_energy"], 0)


if __name__ == "__main__":
    unittest.main()
