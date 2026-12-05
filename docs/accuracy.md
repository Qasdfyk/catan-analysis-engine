# Accuracy: one number per player and game

The move review ([move-review.md](move-review.md)) grades each decision by the chance to win it gave away. Accuracy folds those losses into one score from 0 to 100 per player and game, with lichess's formula and one change: the loss is taken relative to the chance the player had. Lichess's formula as it is failed the check on games between bot levels (below). Lichess ([AccuracyPercent.scala](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala), explained on [lichess.org/page/accuracy](https://lichess.org/page/accuracy)). Code: `include/catan/accuracy.hpp`, `src/accuracy.cpp`, and the page's copy `web/src/accuracy.ts`.

## Why lichess's formula

Lichess's accuracy is computed from the drop in win percentage per move, which is exactly what our review measures, so it applies without translation. It is public, documented and open source, so anyone can check it, and its parts each answer a known weakness of a plain mean (below). Chess.com's accuracy (CAPS2) is not published. A plain mean loss in pp, which `catan_review` still prints, is honest but hard to read for a player.

## How it is computed

**The change: a relative loss.** Before the curve, the loss is scaled by the chance the player had:

```
relative loss = 0.25 * loss / max(chance, 0.02)
```

Giving away half of one's chance costs 12.5 pp whether the chance was 60% or 6%: the size of that loss at the start of a game of four, where every seat has 25%. Chances below 2% count as 2%, so a hopeless position does not turn every crumb into a blunder. Lichess does not need this: its win percentage comes from an engine evaluation through a logistic curve, so a lost or won position already moves little. Our chances are measured directly, and a player who has fallen to 5% simply has 5 pp left to lose.

**A move.** The relative loss in percentage points goes through lichess's curve:

```
accuracy = 103.1668 * exp(-0.04354 * loss_pp) - 3.1669 + 1      clamped to [0, 100]
```

A loss of zero or less scores 100 (a loss below zero is noise in the player's favour). The `+ 1` is lichess's "uncertainty bonus". With it, 5 pp lost scores 80.8, 10 pp 64.6, 40 pp 15.9, 80 pp 1.0.

**A game.** The mean of two means of the move accuracies:

- **weighted by volatility.** The player's chance to win before each graded decision, plus once after the last, is a series. Each move weighs the population standard deviation of a window of that series, clamped to [0.5, 12] pp. The window is a tenth of the decisions, from 2 to 8; the first (window − 2) moves reuse the first window. A move made while the game swings counts more than one in a quiet or decided game;
- **harmonic** (each value counted as at least 1). One bad move pulls it down far more than it pulls the arithmetic mean, so many easy moves cannot hide a blunder.

A second, smaller difference: lichess's series is the whole game, both colours, one point per ply. Ours is the reviewed player's own chance at their own decisions, because the review grades one player's decisions and four players move between them. Which decisions count is the review's choice: no forced moves, no setup, no answers to offers, no discards.

## Testing

`tests/accuracy_cases.py` is an independent port of lichess's Scala (`AccuracyPercent.gameAccuracy` and scalalib's `Maths`) to Python, written from the Scala and not from our code, plus the relative loss. It writes `tests/accuracy-cases.json`, seven games with their expected accuracy, weighted and harmonic means. `tests/accuracy_test.cpp` and `web/src/accuracy.test.ts` check both copies against it to 1e-9, so the C++ and the page cannot drift apart. The page has its own copy because the reviews arrive one by one from Web Workers and the page updates the score "so far" after each.

## Checked on games between bot levels (validation E)

A score of strength should order bot levels as their results do (expert wins most, then hard; easy and medium rarely win) and should be higher for winners. Two sets of 40 games, each with one easy, medium, hard and expert at the table, the seats rotating: `records/levels` (seed 1) and `records/levels2` (seed 7, catan-project's `benchmarks/results/tournament_levels2.txt`: expert won 57.5%, hard 37.5%). The formula was chosen on set 1. Set 2 was played before the choice and reviewed after it, with the formula frozen, so it is the honest check. Numbers from `tools/accuracy_validate.py` over `catan_review --out`; ± is a 95% interval over the 40 players of a level.

| | set 1, lichess as is | set 1, relative loss | **set 2, relative loss** | set 2, lichess as is |
|---|---|---|---|---|
| easy | 93.8 ± 1.9 | 91.0 ± 1.6 | **90.1 ± 1.8** | 93.1 ± 2.2 |
| medium | 92.9 ± 1.7 | 92.8 ± 1.4 | **91.7 ± 1.4** | 93.1 ± 1.6 |
| hard | 89.1 ± 3.3 | 92.7 ± 1.4 | **94.5 ± 1.4** | 90.8 ± 2.8 |
| expert | 96.2 ± 0.8 | 96.7 ± 1.2 | **96.6 ± 0.8** | 95.2 ± 1.2 |
| winners / others | 91.9 / 93.4 | 96.4 / 92.3 | **97.2 / 91.9** | 93.6 / 92.9 |
| correlation with final VP | −0.32 | +0.21 | **+0.40** | −0.15 |
| winner most accurate at the table | 9/40 | 21/40 | **29/40** | 8/40 |

Within a game, how often the stronger level scored higher (set 2, relative loss): expert above medium 37/40, above easy 34/40, above hard 24/40; hard above medium 30/40, above easy 28/40; medium above easy 22/40.

What it shows:

- **Lichess as is fails on both sets.** Hard is lowest, and a higher score goes with fewer points. A player who falls out of the game early has a few percent left and cannot lose more than that, so they look accurate; the leader keeps making decisions worth many points of chance.
- **The relative loss holds on set 2.** The order is easy < medium < hard < expert, the same as the win rates, and on set 2 hard is clearly above medium (it was level on set 1). Winners score higher than the rest, and the winner is the most accurate player at the table in 29 games of 40.
- **What it cannot tell apart:** expert above hard is only 24/40 on set 2 (31/40 on set 1), and medium above easy 22/40. Neighbouring levels are close in one game; the score separates them over many.
- **Part of the winners' lead is built in.** A winner's chance is high, so the same loss in pp is a smaller share of it. The correlation with final points is partly "you were winning", not only "you played well". The order of the levels, whose strength is fixed before the game, is the cleaner evidence.

The three variants tried on set 1 (`records/accuracy-wip/variants.py`, outside the repo): lichess on the contested moves only (chance 5–95%) still put hard lowest (correlation −0.15); a share of best and good grades put hard lowest too; the relative loss was the only one with the levels in order.

## What it does not tell

- **Not comparable with chess.** The curve is lichess's, but the losses are shares of a chance in a game of four. A Catan 90 and a chess 90 are different things.
- **Chosen after seeing the data.** The relative loss was the best of three variants tried on the first set of level games, so the first set flatters it. The second set, reviewed with the formula frozen, confirms it (above), but both sets are bots of four fixed levels.
- **Noise.** A loss below zero (noise in the player's favour) scores 100 and one above zero costs, so noise lowers the score a little: moves graded best or good average about 99, not 100.
- **The floor is a choice.** 2% is round, not fitted. A move made at 1% that gives away the rest counts as 0.25 × 1/2 = 12.5 pp, the same as halving a fair chance.
- **Bots, not people.** Everything above is measured on bots. Set H (games of people, with their consent) checks it; its numbers are published only from 50 games on, because over fewer the means would reveal single games.

## Running it

```bash
build/release/tools/catan_review --threads 16 --out levels.jsonl ~/dev/catan/records/levels/*.json
python3 tools/accuracy_validate.py levels.jsonl ~/dev/catan/records/levels
```

The summary has an "accuracy" column: the mean over the players of each level, one value per player and game, with a 95% interval. `--out` adds the accuracy of each move to its line.
