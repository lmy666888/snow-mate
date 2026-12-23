"""Baselines. Each fills like[a, b]: the estimate that A likes B, between 0 and 1."""

import numpy as np

from .features import MIN_LIKES

# The same weights as private.rule_score in the database; tests compare the two.
WEIGHTS = np.array((0.25, 0.05, 0.15, 0.20, 0.15, 0.10, 0.05, 0.05))
MIN_EXAMPLES = 1000


def harmonic(x, y):
    """High only when both sides are likely to agree."""
    total = x + y
    return np.divide(2 * x * y, total, out=np.zeros_like(total, dtype=float), where=total > 0)


def rules(features):
    return features @ WEIGHTS


def content(riders, log, fallback):
    """RECON style: how often A liked each attribute value that B has. Few likes: rule score."""
    columns = {}
    for index, rider in enumerate(riders):
        values = [("level", rider.level), ("stance", rider.stance)]
        for name in ("styles", "resorts", "languages", "times"):
            values += [(name, v) for v in getattr(rider, name)]
        for value in values:
            columns.setdefault(value, []).append(index)
    has = np.zeros((len(riders), len(columns)))
    for column, members in enumerate(columns.values()):
        has[members, column] = 1
    kinds = np.array([kind for kind, _ in columns])
    likes = log == 1
    count = likes.sum(axis=1, keepdims=True)
    taste = (likes @ has) / np.maximum(count, 1)
    score = np.zeros_like(fallback)
    for kind in set(kinds):
        part = kinds == kind
        held = np.maximum(has[:, part].sum(axis=1), 1)
        score += (taste[:, part] @ has[:, part].T) / held
    return np.where(count >= MIN_LIKES, score / len(set(kinds)), fallback)


def logistic(features, log, fallback):
    """One model for everyone, trained on past likes and passes. Too few examples: rule score."""
    from sklearn.linear_model import LogisticRegression

    seen = log >= 0
    if seen.sum() < MIN_EXAMPLES or len(np.unique(log[seen])) < 2:
        return fallback
    model = LogisticRegression(max_iter=1000).fit(features[seen], log[seen])
    return model.predict_proba(features.reshape(-1, features.shape[-1]))[:, 1].reshape(log.shape)
