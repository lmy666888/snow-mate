import argparse
from pathlib import Path

from .evaluate import run
from .report import markdown

parser = argparse.ArgumentParser(prog="recommender", description="Compare recommenders on invented riders")
parser.add_argument("--riders", type=int, default=600)
parser.add_argument("--seeds", type=int, default=5)
parser.add_argument("--views", type=int, default=30, help="first-period recommendations per rider")
parser.add_argument("--out", type=Path, default=Path("data/ml/recommender/report.md"))
options = parser.parse_args()
text = markdown(run(options.riders, options.seeds, options.views), options.riders, options.seeds, options.views)
options.out.parent.mkdir(parents=True, exist_ok=True)
options.out.write_text(text)
print(text)
