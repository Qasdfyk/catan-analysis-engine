# Accuracy: one number per player and game

The move review ([move-review.md](move-review.md)) grades each decision by the chance to win it gave away. Accuracy folds those losses into one score from 0 to 100 per player and game, with lichess's formula unchanged ([AccuracyPercent.scala](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala), explained on [lichess.org/page/accuracy](https://lichess.org/page/accuracy)). Code: `include/catan/accuracy.hpp`, `src/accuracy.cpp`, and the page's copy `web/src/accuracy.ts`.

## Why lichess's formula

Lichess's accuracy is computed from the drop in win percentage per move, which is exactly what our review measures, so it applies without translation. It is public, documented and open source, so anyone can check it, and its parts each answer a known weakness of a plain mean (below). Chess.com's accuracy (CAPS2) is not published. A plain mean loss in pp, which `catan_review` still prints, is honest but hard to read for a player.

## How it is computed

**A move.** The loss in percentage points of chance to win goes through lichess's curve:

```
accuracy = 103.1668 * exp(-0.04354 * loss_pp) - 3.1669 + 1      clamped to [0, 100]
```

A loss of zero or less scores 100 (a loss below zero is noise in the player's favour). The `+ 1` is lichess's "uncertainty bonus". With it, 5 pp lost scores 80.8, 10 pp 64.6, 40 pp 15.9, 80 pp 1.0.

**A game.** The mean of two means of the move accuracies:

- **weighted by volatility.** The player's chance to win before each graded decision, plus once after the last, is a series. Each move weighs the population standard deviation of a window of that series, clamped to [0.5, 12] pp. The window is a tenth of the decisions, from 2 to 8; the first (window − 2) moves reuse the first window. A move made while the game swings counts more than one in a quiet or decided game;
- **harmonic** (each value counted as at least 1). One bad move pulls it down far more than it pulls the arithmetic mean, so many easy moves cannot hide a blunder.

The one change from lichess: its series is the whole game, both colours, one point per ply. Ours is the reviewed player's own chance at their own decisions, because the review grades one player's decisions and four players move between them. Which decisions count is the review's choice: no forced moves, no setup, no answers to offers, no discards.

## Testing

`tests/accuracy_cases.py` is an independent port of lichess's Scala (`AccuracyPercent.gameAccuracy` and scalalib's `Maths`) to Python, written from the Scala and not from our code. It writes `tests/accuracy-cases.json`, five games with their expected accuracy, weighted and harmonic means. `tests/accuracy_test.cpp` and `web/src/accuracy.test.ts` check both copies against it to 1e-9, so the C++ and the page cannot drift apart. The page has its own copy because the reviews arrive one by one from Web Workers and the page updates the score "so far" after each.

## Checked on games between bot levels (validation E)

TODO numbers

## What it does not tell

- **Not comparable with chess.** Our losses are in a game of four, where chances start at 25%, not 50%, and seldom fall by 30 pp in one move. The same curve gives higher numbers here than in chess for play of the same quality. Scaling the loss (say ×2) would fit Catan better but would no longer be lichess's formula; that choice waits for set H.
- **Noise costs points.** A move within the noise loses about 1.6 pp on average and scores about 94, so a game of only best moves rarely scores 100.
- **A lost game is easy.** When the chance to win is near zero, every move loses almost nothing, so a player who is out of the game early plays "accurately" for the rest of it. Lichess has the same effect in lopsided endgames. The volatility weights shrink those moves, they do not remove them.
- **Bots, not people.** Everything above is measured on bots. Set H (games of people, with their consent) checks it; its numbers are published only from 50 games on, because over fewer the means would reveal single games.

## Running it

```bash
build/release/tools/catan_review --threads 16 --out levels.jsonl ~/dev/catan/records/levels/*.json
```

The summary has an "accuracy" column: the mean over the players of each level, one value per player and game, with a 95% interval. `--out` adds the accuracy of each move to its line.
