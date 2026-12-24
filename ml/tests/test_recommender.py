import unittest
from dataclasses import fields, replace

import numpy as np

from recommender import golden, models
from recommender.evaluate import gini, ndcg, run
from recommender.features import NAMES, directional, history
from recommender.filters import eligible
from recommender.ranking import DAILY_CAP, decks
from recommender.report import WARNING, markdown
from recommender.riders import Rider

A = Rider(1, 30, "US-VT", styles=frozenset({"Freeride"}))
B = Rider(2, 30, "US-NH")


class Filters(unittest.TestCase):
    def test_each_filter_in_both_directions(self):
        self.assertTrue(eligible(A, B))
        for changed in (
            replace(B, id=1),
            replace(B, blocked={1}),
            replace(B, age=17),
            replace(B, purposes=frozenset()),
            replace(B, region="CN-BJ"),
            replace(B, search_regions=frozenset({"US-CO"})),
            replace(B, level="Expert", max_level_gap=2),
        ):
            self.assertFalse(eligible(A, changed), changed)
            self.assertFalse(eligible(changed, A), changed)
        self.assertFalse(eligible(A, B, "dating"))


class Scores(unittest.TestCase):
    def test_only_allowed_facts(self):
        self.assertEqual(
            {f.name for f in fields(Rider)},
            {"id", "age", "region", "level", "stance", "styles", "resorts", "days", "languages", "times",
             "purposes", "search_regions", "max_level_gap", "blocked", "is_new"},
        )
        self.assertEqual(NAMES, ("level", "stance", "styles", "resorts", "days", "languages", "times", "history"))
        self.assertAlmostEqual(models.WEIGHTS.sum(), 1)

    def test_direction_matters_and_blank_is_neutral(self):
        both = replace(B, styles=frozenset({"Freeride", "Groomers"}))
        self.assertEqual(directional(A, both)[2], 1)
        self.assertEqual(directional(both, A)[2], 0.5)
        self.assertEqual(directional(B, A)[2], 0.5)

    def test_history_needs_enough_likes(self):
        self.assertEqual(history([A] * 4, A), 0.5)
        self.assertEqual(history([A] * 5, A), 1)

    def test_harmonic_punishes_one_sided_interest(self):
        value = models.harmonic(np.array([1.0, 0.5, 0.0]), np.array([0.0, 0.5, 0.0]))
        self.assertEqual(value.tolist(), [0, 0.5, 0])

    def test_too_little_data_uses_the_rule_score(self):
        rule = np.full((2, 2), 0.3)
        log = np.array([[-1, 1], [0, -1]])
        self.assertIs(models.logistic(np.zeros((2, 2, 8)), log, rule), rule)
        self.assertEqual(models.content([A, B], log, rule).tolist(), rule.tolist())

    def test_database_scores_are_current(self):
        self.assertEqual(golden.PATH.read_text(), golden.sql())


class Ranking(unittest.TestCase):
    def setUp(self):
        # Everyone would rank rider 0 first.
        n = 200
        self.score = np.tile(np.linspace(1, 0, n), (n, 1))
        self.allowed = ~np.eye(n, dtype=bool)
        self.new = np.arange(n) >= 180

    def test_popular_riders_are_limited_and_new_ones_seen(self):
        rng = np.random.default_rng(0)
        _, greedy = decks(self.score, self.allowed, self.new, rng, fair=False)
        result, fair = decks(self.score, self.allowed, self.new, rng)
        self.assertGreater(greedy.max(), 190)
        self.assertLessEqual(fair.max(), DAILY_CAP)
        self.assertEqual(greedy[self.new].sum(), 0)
        self.assertGreater(fair[self.new].min(), 0)
        self.assertLess(gini(fair), gini(greedy))
        self.assertTrue(all(len(set(d)) == 10 for d in result))

    def test_small_pool_still_fills_the_deck(self):
        allowed = np.zeros((60, 60), dtype=bool)
        allowed[:, :4] = True
        result, _ = decks(np.zeros((60, 60)), allowed, np.zeros(60, dtype=bool), np.random.default_rng(0))
        self.assertTrue(all(len(d) == 4 for d in result))


class Metrics(unittest.TestCase):
    def test_known_values(self):
        self.assertEqual(gini([1, 1, 1]), 0)
        self.assertAlmostEqual(gini([0, 0, 1]), 2 / 3)
        self.assertEqual(ndcg([1, 0], 1), 1)
        self.assertIsNone(ndcg([0], 0))

    def test_report_says_it_is_not_real(self):
        text = markdown(run(90, 1, 5), 90, 1, 5)
        self.assertLess(text.index(WARNING), text.index("|"))
        self.assertIn("不代表真实效果", text)
