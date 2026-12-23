"""Compares the baselines on invented riders. Says nothing about real people."""

import numpy as np

from . import models
from .features import directional, history
from .filters import eligible
from .ranking import decks
from .riders import LEVELS, synthetic

SIZE = 10
MODELS = ("random", "rules", "content", "logistic")


def world(count, rng, views=30):
    """Riders, who may meet, invented tastes, and a first period of random recommendations."""
    riders = synthetic(count, rng)
    allowed = np.array([[eligible(a, b) for b in riders] for a in riders])
    base = np.array([[directional(a, b) for b in riders] for a in riders])
    # Invented tastes, on purpose unlike the rule weights: personal weights, a random part that no
    # feature explains, and noise per pair.
    weights = np.array((1.5, 0.1, 1.2, 1.0, 1.4, 0.8, 0.3, 0)) * rng.lognormal(0, 0.6, (count, 8))
    unexplained = rng.normal(0, 0.8, count)
    logit = np.einsum("abk,ak->ab", base, weights) + unexplained + rng.normal(0, 0.7, (count, count))
    likes = 1 / (1 + np.exp(-(logit - np.median(logit[allowed]) - 1.0)))
    liked = rng.random((count, count)) < likes
    log = np.full((count, count), -1)
    is_new = np.array([r.is_new for r in riders])
    for a in np.flatnonzero(~is_new):
        pool = np.flatnonzero(allowed[a] & ~is_new)
        seen = rng.permutation(pool)[:views]
        log[a, seen] = liked[a, seen]
    return riders, allowed, base, liked, log, is_new


def score(name, riders, base, log, rng):
    if name == "random":
        return rng.random(log.shape)
    features = base.copy()
    for a in range(len(riders)):
        past = [riders[b] for b in np.flatnonzero(log[a] == 1)]
        features[a, :, 7] = [history(past, b) for b in riders]
    like = models.rules(features)
    if name == "content":
        like = models.content(riders, log, like)
    elif name == "logistic":
        like = models.logistic(features, log, like)
    return models.harmonic(like, like.T)


def ndcg(relevant, possible):
    if not possible:
        return None
    gain = sum(r / np.log2(i + 2) for i, r in enumerate(relevant))
    return gain / sum(1 / np.log2(i + 2) for i in range(min(possible, SIZE)))


def gini(shown):
    x = np.sort(np.asarray(shown, dtype=float))
    if not x.sum():
        return 0.0
    return float((2 * np.arange(1, len(x) + 1) - len(x) - 1) @ x / (len(x) * x.sum()))


def measure(riders, allowed, liked, log, is_new, result, shown):
    """Only pairs that neither rider has judged before count as candidates."""
    mutual = liked & liked.T
    reachable = allowed.any(axis=0)
    rates, gains = np.full(len(riders), np.nan), []
    for viewer, deck in enumerate(result):
        if len(deck):
            rates[viewer] = mutual[viewer, deck].mean()
            gain = ndcg(mutual[viewer, deck], int(mutual[viewer, allowed[viewer]].sum()))
            if gain is not None:
                gains.append(gain)
    level = {x: float(np.nanmean(rates[[r.level == x for r in riders]])) for x in LEVELS}
    fresh = is_new & reachable
    return {
        "match_rate": float(np.nanmean(rates)),
        "ndcg": float(np.mean(gains)),
        "coverage": float((shown[reachable] > 0).mean()),
        "gini": gini(shown[reachable]),
        "max_shown": int(shown.max()),
        "new_unseen": float((shown[fresh] == 0).mean()),
        "level_gap": max(level.values()) - min(level.values()),
        **{f"level_{k}": v for k, v in level.items()},
    }


def run(count=600, seeds=5, views=30):
    rows = {}
    for seed in range(seeds):
        riders, allowed, base, liked, log, is_new = world(count, np.random.default_rng(seed), views)
        open_pairs = allowed & (log < 0) & (log.T < 0)
        for name in MODELS:
            values = score(name, riders, base, log, np.random.default_rng(1000 + seed))
            for fair in (False, True):
                rng = np.random.default_rng(2000 + seed)
                result, shown = decks(values, open_pairs, is_new, rng, SIZE, fair)
                rows.setdefault((name, fair), []).append(
                    measure(riders, open_pairs, liked, log, is_new, result, shown)
                )
    return {
        key: {m: (float(np.mean([r[m] for r in found])), float(np.std([r[m] for r in found]))) for m in found[0]}
        for key, found in rows.items()
    }
