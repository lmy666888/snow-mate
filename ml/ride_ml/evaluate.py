"""Scores the baselines on riders they were not trained on."""

from dataclasses import dataclass

import lightgbm
import numpy as np
from sklearn.model_selection import GroupKFold

MAX_LEAVE_ONE_OUT = 10
FOLDS = 5
PARAMETERS = {
    "n_estimators": 150,
    "learning_rate": 0.05,
    "num_leaves": 15,
    "min_child_samples": 10,
    "class_weight": "balanced",
    # One thread and fixed seeds: the same data gives the same report.
    "random_state": 0,
    "deterministic": True,
    "force_col_wise": True,
    "n_jobs": 1,
    "verbosity": -1,
}


class EvaluationError(ValueError):
    pass


def rider_splits(riders):
    """(method, [(train rows, test rows)]). No rider is ever on both sides."""
    riders = np.asarray(riders)
    names = np.unique(riders)
    if len(names) < 2:
        raise EvaluationError("At least two riders with usable windows are needed")
    if len(names) <= MAX_LEAVE_ONE_OUT:
        method = "leave one rider out"
        splits = [
            (np.flatnonzero(riders != n), np.flatnonzero(riders == n)) for n in names
        ]
    else:
        method = f"GroupKFold by rider, {FOLDS} folds"
        splits = list(GroupKFold(FOLDS).split(riders, groups=riders))
    for train, test in splits:
        if set(riders[train]) & set(riders[test]):
            raise EvaluationError("A rider is in both training and test data")
    return method, splits


def fit_lightgbm(x, y):
    return lightgbm.LGBMClassifier(**PARAMETERS).fit(x, y)


def predict_majority(x, y, _test):
    names, counts = np.unique(y, return_counts=True)
    return np.full(len(_test), names[np.argmax(counts)])


def predict_lightgbm(x, y, test):
    if len(np.unique(y)) == 1:
        return np.full(len(test), y[0])
    # Plain arrays in, plain arrays out; labels are encoded by LightGBM.
    return fit_lightgbm(x, y).predict(test)


BASELINES = {"majority": predict_majority, "lightgbm": predict_lightgbm}


def confusion(truth, predicted, actions):
    index = {a: i for i, a in enumerate(actions)}
    matrix = np.zeros((len(actions), len(actions)), int)
    for t, p in zip(truth, predicted):
        matrix[index[t], index[p]] += 1
    return matrix


def f1_scores(matrix):
    hits = np.diag(matrix)
    total = matrix.sum(axis=0) + matrix.sum(axis=1)
    return np.divide(2.0 * hits, total, out=np.zeros(len(hits)), where=total > 0)


def macro_f1(truth, predicted, actions):
    """Mean F1 over the actions that occur in the truth."""
    matrix = confusion(truth, predicted, actions)
    return float(f1_scores(matrix)[matrix.sum(axis=1) > 0].mean())


@dataclass
class Result:
    method: str
    folds: int
    actions: list
    windows_per_action: dict
    riders_per_action: dict
    windows_per_rider: dict
    models: dict


def evaluate(x, actions, riders):
    y, riders = np.asarray(actions), np.asarray(riders)
    method, splits = rider_splits(riders)
    names = sorted(set(y.tolist()))
    models = {}
    for name, predict in BASELINES.items():
        predicted = np.empty(len(y), dtype=y.dtype)
        for train, test in splits:
            predicted[test] = predict(x[train], y[train], x[test])
        matrix = confusion(y, predicted, names)
        models[name] = {
            "macroF1": macro_f1(y, predicted, names),
            "accuracy": float(np.mean(predicted == y)),
            "f1": dict(zip(names, f1_scores(matrix).tolist())),
            "confusion": matrix.tolist(),
            "riders": {
                r: {
                    "macroF1": macro_f1(y[riders == r], predicted[riders == r], names),
                    "accuracy": float(np.mean(predicted[riders == r] == y[riders == r])),
                }
                for r in np.unique(riders).tolist()
            },
        }
    return Result(
        method=method,
        folds=len(splits),
        actions=names,
        windows_per_action={a: int(np.sum(y == a)) for a in names},
        riders_per_action={a: len(set(riders[y == a])) for a in names},
        windows_per_rider={r: int(np.sum(riders == r)) for r in np.unique(riders).tolist()},
        models=models,
    )
