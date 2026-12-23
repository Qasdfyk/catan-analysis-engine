# Accuracy: one number per player and game

The move review ([move-review.md](move-review.md)) grades each decision by the chance to win it gave away. Accuracy folds those losses into one score from 0 to 100 per player and game, with lichess's formula and two changes: the loss is taken relative to the chance the player had, and decisions made with no chance left do not count. Lichess's formula as it is failed the check on games between bot levels (below). Lichess's code ([AccuracyPercent.scala](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala), explained on [lichess.org/page/accuracy](https://lichess.org/page/accuracy)) is public. Ours: `include/catan/accuracy.hpp` and `src/accuracy.cpp`.

**The page does not show it.** Losses are shares of a chance and most of some 70 decisions are easy, so a player who lost the game by three mistakes still scored 99, which nobody believes. The review page gives the counts instead ("65 of 75 good decisions"). The score stays a measuring tool: it orders bot levels by strength, as shown below.

## Why lichess's formula

Lichess's accuracy is computed from the drop in win percentage per move, which is exactly what our review measures, so it applies without translation. It is public, documented and open source, so anyone can check it, and its parts each answer a known weakness of a plain mean (below). Chess.com's accuracy (CAPS2) is not published. A plain mean loss in pp, which `catan_review` still prints, is honest but hard to read for a player.

## How it is computed

**A relative loss.** Before the curve, the loss is scaled by the chance the player had:

```
relative loss = 0.25 * loss / chance
```

Giving away half of one's chance costs 12.5 pp whether the chance was 60% or 6%: the size of that loss at the start of a game of four, where every seat has 25%. Lichess does not need this: its win percentage comes from an engine evaluation through a logistic curve, so a lost or won position already moves little. Our chances are measured directly, and a player who has fallen to 5% simply has 5 pp left to lose.

**No decisions without a chance.** A decision made with less than a 2% chance to win is left out: whatever a player who is out of the game does costs nothing. This came from a real screen. A test script that clicks at random put its settlements on two poor corners, was at 0% before the first roll and lost 2 to 10. The review gave it an accuracy of 100, for twenty-four perfect moves in a lost game. With the rule it got 36.

**A move.** The relative loss in percentage points goes through lichess's curve:

```
accuracy = 103.1668 * exp(-0.04354 * loss_pp) - 3.1669 + 1      clamped to [0, 100]
```

A loss of zero or less scores 100 (a loss below zero is noise in the player's favour). The `+ 1` is lichess's "uncertainty bonus". With it, 5 pp lost scores 80.8, 10 pp 64.6, 40 pp 15.9, 80 pp 1.0.

**A game.** The mean of two means of the move accuracies:

- **weighted by volatility.** The player's chance to win before each graded decision, plus once after the last, is a series. Each move weighs the population standard deviation of a window of that series, clamped to [0.5, 12] pp. The window is a tenth of the decisions, from 2 to 8; the first (window − 2) moves reuse the first window. A move made while the game swings counts more than one in a quiet or decided game;
- **harmonic** (each value counted as at least 1). One bad move pulls it down far more than it pulls the arithmetic mean, so many easy moves cannot hide a blunder.

A second, smaller difference: lichess's series is the whole game, both colours, one point per ply. Ours is the reviewed player's own chance at their own decisions, because the review grades one player's decisions and four players move between them. Which decisions count: the two settlements of the setup, as the [setup review](setup-review.md) values them, then every decision of the move review, answers to offers and discards included. Forced moves and the setup's roads are not among them.

## Testing

`tests/accuracy_cases.py` is an independent port of lichess's Scala (`AccuracyPercent.gameAccuracy` and scalalib's `Maths`) to Python, written from the Scala and not from our code, plus the relative loss. It writes `tests/accuracy-cases.json`, seven games with their expected accuracy, weighted and harmonic means. `tests/accuracy_test.cpp` checks the C++ against it to 1e-9.

## Checked on games between bot levels (validation E)

A score of strength should order bot levels as their results do (expert wins most, then hard; easy and medium rarely win) and should be higher for winners. Two sets of 40 games, each with one easy, medium, hard and expert at the table, the seats rotating: `records/levels` (seed 1) and `records/levels2` (seed 7, catan-project's `benchmarks/results/tournament_levels2.txt`: expert won 57.5%, hard 37.5%). The formula was chosen on set 1. Set 2 was played before the choice and reviewed after it, with the formula frozen, so it is the honest check. Numbers from `tools/accuracy_validate.py` over `catan_review --out`; ± is a 95% interval over the 40 players of a level.

| | set 1, lichess as is | set 1, ours without the setup | set 1, ours | **set 2, ours** | set 2, lichess as is |
|---|---|---|---|---|---|
| easy | 96.1 ± 1.0 | 91.4 ± 2.0 | 88.6 ± 2.8 | **87.6 ± 2.6** | 95.5 ± 1.3 |
| medium | 94.9 ± 1.9 | 94.8 ± 1.0 | 92.8 ± 1.5 | **91.4 ± 1.1** | 95.5 ± 1.0 |
| hard | 94.1 ± 1.8 | 95.6 ± 1.0 | 94.1 ± 1.4 | **96.1 ± 0.9** | 94.4 ± 2.1 |
| expert | 98.1 ± 0.4 | 98.4 ± 0.6 | 97.8 ± 0.7 | **97.2 ± 0.9** | 97.7 ± 0.5 |
| winners / others | 95.6 / 95.9 | 98.2 / 94.0 | 97.6 / 91.9 | **98.2 / 91.3** | 96.8 / 95.5 |
| correlation with final VP | −0.25 | +0.41 | +0.52 | **+0.64** | −0.08 |
| winner most accurate at the table | 11/40 | 27/40 | 26/40 | **30/40** | 11/40 |

Within a game, how often the stronger level scored higher (set 2, ours): expert above medium 36/40, above easy 36/40, above hard 25/40; hard above medium 32/40, above easy 35/40; medium above easy 25/40.

The relative loss was chosen on set 1 in the first version of the score. The setup settlements and the 2% rule came later and were chosen on set 1 again, before set 2 was reviewed with them. Set 2 had been used to check the first version, so it is a second look at the same games, not a fresh set.

What it shows:

- **Lichess as is fails on both sets.** Hard is lowest, and a higher score does not go with more points. A player who falls out of the game early has a few percent left and cannot lose more than that, so they look accurate; the leader keeps making decisions worth many points of chance.
- **The relative loss holds on set 2.** The order is easy < medium < hard < expert, the same as the win rates, and hard is clearly above medium. Winners score higher than the rest, and the winner is the most accurate player at the table in 30 games of 40.
- **The setup belongs in the score.** With it the score follows the final points better on both sets (+0.41 to +0.52, +0.53 to +0.64), and it separates the levels more.
- **What it cannot tell apart:** expert above hard is only 25/40 on set 2 (31/40 on set 1), and medium above easy 25/40. Neighbouring levels are close in one game; the score separates them over many.
- **Part of the winners' lead is built in.** A winner's chance is high, so the same loss in pp is a smaller share of it. The correlation with final points is partly "you were winning", not only "you played well". The order of the levels, whose strength is fixed before the game, is the cleaner evidence.

Tried on set 1 for the first version (outside the repo): lichess on the contested moves only (chance 5–95%) still put hard lowest (correlation −0.15); a share of best and good grades put hard lowest too; the relative loss was the only one with the levels in order.

## What it does not tell

- **Not comparable with chess.** The curve is lichess's, but the losses are shares of a chance in a game of four. A Catan 90 and a chess 90 are different things.
- **Chosen after seeing the data.** The variants were chosen on the first set of level games, so the first set flatters them. The second set confirms them (above), but both sets are bots of four fixed levels.
- **Noise.** A loss below zero (noise in the player's favour) scores 100 and one above zero costs, so noise lowers the score a little: moves graded best or good average about 99, not 100.
- **The 2% line is a choice.** It is round, not fitted.
- **Bots, not people.** Everything above is measured on bots ([plan.md](plan.md#still-open)).

## Running it

```bash
build/release/tools/catan_review --setup --threads 16 --out levels.jsonl ~/dev/catan/records/levels/*.json
python3 tools/accuracy_validate.py levels.jsonl ~/dev/catan/records/levels
```

The summary has an "accuracy" column: the mean over the players of each level, one value per player and game, with a 95% interval. `--out` adds the accuracy of each move to its line. Without `--setup` the score covers the decisions after the setup only.
