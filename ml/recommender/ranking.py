"""Turns scores into decks: 10% exploration, a place for new riders, and an exposure limit."""

import math

import numpy as np

DAILY_CAP = 40
NEW_RIDER_VIEWS = 20


def decks(score, allowed, is_new, rng, size=10, fair=True):
    """Deck of each viewer, as rider indexes. fair=False ranks by score alone."""
    shown = np.zeros(len(score), dtype=int)
    result = [np.array([], dtype=int)] * len(score)
    for viewer in rng.permutation(len(score)):
        pool = np.flatnonzero(allowed[viewer])
        if not fair:
            result[viewer] = pool[np.argsort(-score[viewer, pool], kind="stable")][:size]
        else:
            open_pool = pool[shown[pool] < DAILY_CAP]
            explore = rng.permutation(open_pool)[: math.ceil(size * 0.1)]
            fresh = pool[is_new[pool] & (shown[pool] < NEW_RIDER_VIEWS) & ~np.isin(pool, explore)]
            fresh = rng.permutation(fresh)
            fresh = fresh[np.argsort(shown[fresh], kind="stable")][: 1 if size >= 5 else 0]
            extra = np.concatenate([explore, fresh]).astype(int)
            rest = pool[~np.isin(pool, extra)]
            order = np.lexsort((-score[viewer, rest], shown[rest] >= DAILY_CAP))
            deck = list(rest[order][: size - math.ceil(size * 0.1) - (1 if size >= 5 else 0)])
            for rider in extra:
                deck.insert(int(rng.integers(len(deck) + 1)), rider)
            result[viewer] = np.array(deck, dtype=int)
        shown[result[viewer]] += 1
    return result, shown
