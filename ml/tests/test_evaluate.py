import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from ride_ml.__main__ import ROOT, main, run, safe_output
from ride_ml.dataset import DatasetError
from ride_ml.evaluate import (
    EvaluationError,
    confusion,
    evaluate,
    f1_scores,
    macro_f1,
    rider_splits,
)
from ride_ml.report import markdown, warnings
from ride_ml.synthetic import write_dataset
from ride_ml.windows import WindowCounts

ACTIONS = ("carve_heel", "carve_toe", "fall", "stationary")


class SplitTest(unittest.TestCase):
    def test_no_rider_is_on_both_sides(self):
        rng = np.random.default_rng(1)
        for count, folds in ((2, 2), (6, 6), (10, 10), (11, 5), (40, 5)):
            riders = rng.permutation(
                [f"R{r:03d}" for r in range(count) for _ in range(rng.integers(1, 30))]
            )
            _, splits = rider_splits(riders)
            self.assertEqual(len(splits), folds)
            for train, test in splits:
                self.assertFalse(set(riders[train]) & set(riders[test]))
                self.assertEqual(len(train) + len(test), len(riders))
            tested = np.sort(np.concatenate([test for _, test in splits]))
            np.testing.assert_array_equal(tested, np.arange(len(riders)))

    def test_one_rider_cannot_be_evaluated(self):
        with self.assertRaises(EvaluationError):
            rider_splits(["R001"] * 5)

    def test_a_rider_signature_does_not_leak(self):
        # The feature names the rider and each rider does one action only.
        # Leaking a rider would score near 1; honest splits cannot.
        riders = np.repeat([f"R{i:03d}" for i in range(6)], 40)
        x = np.repeat(np.arange(6.0), 40)[:, None]
        actions = np.repeat(["fall", "other"] * 3, 40)
        result = evaluate(x, actions, riders)
        self.assertLess(result.models["lightgbm"]["accuracy"], 0.6)


class ScoreTest(unittest.TestCase):
    def test_scores_match_a_worked_example(self):
        truth, predicted = list("aaab"), list("aabb")
        matrix = confusion(truth, predicted, ["a", "b", "c"])
        self.assertEqual(matrix.tolist(), [[2, 1, 0], [0, 1, 0], [0, 0, 0]])
        np.testing.assert_allclose(f1_scores(matrix), [0.8, 2 / 3, 0])
        # "c" never occurs, so it does not pull the mean down.
        self.assertAlmostEqual(macro_f1(truth, predicted, ["a", "b", "c"]), 11 / 15)

    def test_majority_uses_the_training_riders_only(self):
        riders = ["R001"] * 9 + ["R002"] * 3
        actions = ["fall"] * 9 + ["other"] * 3
        result = evaluate(np.zeros((12, 1)), actions, riders)
        self.assertEqual(result.models["majority"]["accuracy"], 0)


class ReportTest(unittest.TestCase):
    def result(self, riders, actions=("fall", "other")):
        rows = [(r, a) for r in range(riders) for a in actions]
        return evaluate(
            np.zeros((len(rows), 1)), [a for _, a in rows], [f"R{r:03d}" for r, _ in rows]
        )

    def test_warnings_come_first(self):
        few = self.result(2)
        self.assertEqual(len(warnings("real_unverified", few)), 2)
        self.assertEqual(warnings("real_unverified", self.result(5)), [])
        text = markdown("synthetic", few, WindowCounts(used=4), 1, 0.5)
        for part in ("仅验证流程，不代表真实准确率", "只有 2 名滑手", "fall（2 人）"):
            self.assertLess(text.index(part), text.index("macro F1"))
            self.assertIn(part, text)
        real = markdown("real_unverified", self.result(5), WindowCounts(used=10), 1, 0.5)
        self.assertNotIn("合成", real)
        self.assertIn("REAL · UNVERIFIED", real)

    def test_labelled_actions_without_windows_are_named(self):
        text = markdown(
            "real_unverified",
            self.result(5),
            WindowCounts(used=10),
            1,
            0.5,
            ["edge_change_heel_to_toe"],
        )
        self.assertLess(text.index("edge_change_heel_to_toe"), text.index("macro F1"))

    def test_one_rare_action_is_named(self):
        riders = [f"R{r:03d}" for r in range(6)] + ["R000"]
        result = evaluate(np.zeros((7, 1)), ["fall"] * 6 + ["carve_toe"], riders)
        (warning,) = warnings("real_unverified", result)
        self.assertIn("carve_toe（1 人）", warning)


class PipelineTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_synthetic_data_runs_through_and_repeats(self):
        training = write_dataset(self.folder / "in", 4, 1, actions=ACTIONS)
        out, summary = run([training], self.folder / "in", self.folder / "out")
        report = (out / "report.md").read_text(encoding="utf-8")
        for part in ("仅验证流程，不代表真实准确率", "混淆矩阵", "每名滑手", "R004"):
            self.assertIn(part, report)
        self.assertTrue((out / "model.txt").exists())
        self.assertEqual(len(summary["trainedOn"]), 4)
        models = summary["result"]["models"]
        # The invented actions are easy: this checks the wiring, not a skill.
        self.assertGreater(models["lightgbm"]["macroF1"], models["majority"]["macroF1"])
        run([training], self.folder / "in", self.folder / "again")
        for name in ("report.md", "run.json", "model.txt"):
            self.assertEqual(
                (out / name).read_bytes(), (self.folder / "again" / name).read_bytes()
            )

    def test_results_cannot_be_written_next_to_the_code(self):
        for path in ("ml/out", "docs", "database"):
            with self.assertRaises(DatasetError):
                safe_output(ROOT / path)
        safe_output(ROOT / "data/ml/never-created")
        (self.folder / "old.txt").write_text("x")
        with self.assertRaisesRegex(DatasetError, "already contains"):
            safe_output(self.folder)

    def test_a_problem_is_reported_without_a_result(self):
        file = self.folder / "a.training.json"
        file.write_text(json.dumps({"schema": "other"}))
        errors = io.StringIO()
        with contextlib.redirect_stderr(errors):
            code = main([str(file), "--logs", str(self.folder), "--out", str(self.folder / "o")])
        self.assertEqual(code, 1)
        self.assertIn("not a training export", errors.getvalue())
        self.assertFalse((self.folder / "o").exists())


if __name__ == "__main__":
    unittest.main()
