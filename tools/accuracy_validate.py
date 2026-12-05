"""
Validation E of accuracy (docs/accuracy.md): does the score order bot levels
and winners the way strength does?

Reads the per-decision lines of `catan_review --out` and the records they came
from, computes each player's accuracy per game with tests/accuracy_cases.py
(the independent port of lichess), and prints for two formulas, lichess's as
it is and ours with the relative loss:

  - the mean of each level with a 95% interval (normal, over players);
  - within each game, how often one level scored above another;
  - winners against the rest, the correlation with final victory points, and
    how often the winner was the most accurate at the table.

Players are named after their level ("hard 2" -> hard), as catan_review does.

  build/release/tools/catan_review --threads 4 --out levels.jsonl RECORDS/*.json
  python3 tools/accuracy_validate.py levels.jsonl RECORDS
"""
import glob
import importlib.util
import json
import math
import os
import statistics as st
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ref", os.path.join(HERE, "..", "tests", "accuracy_cases.py"))
ref = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ref)

LEVELS = ["easy", "medium", "hard", "expert"]


def plain(reviews):
    """Lichess's formula as it is: the loss in pp, not relative to the chance."""
    relative = ref.relative
    ref.relative = lambda loss, chance: loss
    try:
        return ref.game(reviews)["accuracy"]
    finally:
        ref.relative = relative


def ours(reviews):
    return ref.game(reviews)["accuracy"]


def main(reviews_path, records_dir):
    results = {}
    for path in glob.glob(os.path.join(records_dir, "*.json")):
        with open(path) as f:
            record = json.load(f)
        results[os.path.basename(path)[:-5]] = (record["result"]["winner_seat"], record["result"]["victory_points"])

    players = {}
    with open(reviews_path) as f:
        for line in f:
            r = json.loads(line)
            players.setdefault((r["game"], r["seat"], r["level"]), []).append(r)
    for reviews in players.values():
        reviews.sort(key=lambda r: r["state"])

    for name, formula in [("lichess as is", plain), ("relative loss", ours)]:
        rows = []
        for (game, seat, level), reviews in players.items():
            winner, points = results[game]
            rows.append(dict(game=game, level=level, accuracy=formula(reviews), points=points[seat], won=winner == seat))
        print(name)
        for level in LEVELS:
            xs = [r["accuracy"] for r in rows if r["level"] == level]
            if len(xs) < 2:
                continue
            half = 1.96 * st.stdev(xs) / math.sqrt(len(xs))
            print(f"  {level:7s} {st.mean(xs):5.1f} ± {half:.1f}  (n={len(xs)})")
        games = {}
        for r in rows:
            games.setdefault(r["game"], {})[r["level"]] = r
        for i, low in enumerate(LEVELS):
            for high in LEVELS[i + 1:]:
                both = [g for g in games.values() if low in g and high in g]
                if both:
                    above = sum(g[high]["accuracy"] > g[low]["accuracy"] for g in both)
                    print(f"    {high} above {low}: {above}/{len(both)}")
        won = [r["accuracy"] for r in rows if r["won"]]
        lost = [r["accuracy"] for r in rows if not r["won"]]
        corr = st.correlation([r["accuracy"] for r in rows], [r["points"] for r in rows])
        print(f"  winners {st.mean(won):.1f}, others {st.mean(lost):.1f}; corr with final VP {corr:+.2f}")
        top = sum(max(g.values(), key=lambda r: r["accuracy"])["won"] for g in games.values())
        print(f"  winner most accurate at the table: {top}/{len(games)}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
