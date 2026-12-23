"""Evaluates the baselines and writes a report, a model and a data list."""

import argparse
import json
import sys
from dataclasses import asdict
from datetime import datetime
from importlib.metadata import version
from pathlib import Path

import numpy as np

from .dataset import DatasetError, load_rides
from .evaluate import PARAMETERS, EvaluationError, evaluate, fit_lightgbm
from .features import NAMES, extract
from .report import markdown, warnings
from .smb import LogError
from .windows import WindowCounts, cut

ROOT = Path(__file__).resolve().parents[2]


def safe_output(path):
    """Results contain rider data: inside this public repository only data/."""
    path = Path(path).resolve()
    if path.is_relative_to(ROOT) and not path.is_relative_to(ROOT / "data"):
        raise DatasetError(f"{path}: write to data/ or outside the repository")
    if path.exists() and any(path.iterdir()):
        raise DatasetError(f"{path}: already contains files")
    return path


def run(training, logs, out, window_s=1.0, step_s=0.5):
    out = safe_output(out)
    rides = load_rides(training, logs)
    counts, windows, rows = WindowCounts(), [], []
    for ride in rides:
        cut_windows, _ = cut(ride, window_s, step_s, counts)
        windows += cut_windows
        rows.append(extract(ride, cut_windows))
    if not windows:
        raise EvaluationError("No window is covered well enough by a label")
    x = np.vstack(rows)
    actions = [w.action for w in windows]
    result = evaluate(x, actions, [w.rider for w in windows])
    origin = rides[0].origin
    unused = sorted({x.action for r in rides for x in r.labels} - set(actions))
    out.mkdir(parents=True, exist_ok=True)
    (out / "report.md").write_text(
        markdown(origin, result, counts, window_s, step_s, unused), encoding="utf-8"
    )
    summary = {
        "schema": "snowmate.ml_report",
        "origin": origin,
        "warnings": warnings(origin, result, unused),
        "windowSeconds": window_s,
        "stepSeconds": step_s,
        "counts": {**asdict(counts), "agreement": counts.agreement},
        "result": asdict(result),
        "features": NAMES,
        "parameters": PARAMETERS,
        "packages": {p: version(p) for p in ("numpy", "scikit-learn", "lightgbm")},
        # To find what must be rebuilt when a rider withdraws consent.
        "trainedOn": [
            {
                "ride": r.id,
                "rider": r.rider,
                "deviceId": r.log.header.device_id,
                "logSessionId": r.log.header.session_id,
            }
            for r in rides
        ],
    }
    (out / "run.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    # Trained on every rider, so the scores above are not this model's scores.
    if len(set(actions)) > 1:
        fit_lightgbm(x, np.asarray(actions)).booster_.save_model(out / "model.txt")
    return out, summary


def main(argv=None):
    parser = argparse.ArgumentParser(prog="ride_ml", description=__doc__)
    parser.add_argument("training", nargs="+", type=Path, help="*.training.json")
    parser.add_argument("--logs", type=Path, default=ROOT / "data")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--window", type=float, default=1.0, help="seconds")
    parser.add_argument("--step", type=float, default=0.5, help="seconds")
    args = parser.parse_args(argv)
    out = args.out or ROOT / "data/ml" / datetime.now().strftime("%Y%m%d-%H%M%S")
    try:
        out, summary = run(args.training, args.logs, out, args.window, args.step)
    except (DatasetError, EvaluationError, LogError, ValueError, OSError) as error:
        print(f"Not evaluated: {error}", file=sys.stderr)
        return 1
    for warning in summary["warnings"]:
        print(warning.replace("**", ""))
    print(f"Report: {out / 'report.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
