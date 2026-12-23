# Plan

The goal: play Catan against bots in the browser, then get a review of the game, like the game review on chess.com. A chance-to-win curve, the luck split from the decisions, and every decision graded against the best move, judged only on what the player could see. The review looks at finished games only. It gives no advice during a game.

The project is finished. This page lists the steps it was built in, because the other docs point at their numbers, and what was left out on purpose.

## Steps

| Step | What | Notes |
|---|---|---|
| 1–3 | Game records in catan-project: a versioned JSON format, every finished game saved, a playtest | [game-record.md](https://github.com/Qasdfyk/catan-project/blob/main/docs/game-record.md) in catan-project |
| 4–6 | The rules engine in C++20: board as indices and bitmasks, the full rules with trading between players | [rules-engine.md](rules-engine.md) |
| 7 | The difference test against catan-project's Python rules | [difftest.md](difftest.md) |
| 8 | Speed against the Python engines, a `perf` profile | [performance.md](performance.md) |
| 9 | WebAssembly build and the replay viewer on GitHub Pages | [web.md](web.md) |
| 9b | A zoo of bot styles on the platform | [zoo.md](zoo.md) |
| 10, 10a | Win chances by Monte Carlo, the luck split, calibration; the zoo ported to C++ | [win-chances.md](win-chances.md), [zoo.md](zoo.md) |
| 10b | The arena with SPRT, the Catanatron bridge, validation set A, sanity positions C | [arena.md](arena.md) |
| 10c | MAP-Elites over the zoo | [map-elites.md](map-elites.md) |
| 11 | Setup review: every corner of the initial placement graded | [setup-review.md](setup-review.md) |
| 12a, 12b | The ISMCTS bot, its use as the platform's expert level, and golden positions B | [mcts.md](mcts.md), [expert.md](expert.md) |
| 13a–13c | "Review this game" on catan-project's end screen, a start page for players, the converter interface | [web.md](web.md#review-this-game), [converters.md](converters.md) |
| 13 | The move review: every decision graded by the chance to win it gave away, on what the player knew, with the best move and why; accuracy per player, for the validation tools | [move-review.md](move-review.md), [accuracy.md](accuracy.md) |
| 19 | A game against three bots on the site itself, and its review one click after the end | [web.md](web.md#the-play-page) |
| 20 | Bots with table manners, turns judged as a whole, answers to offers and discards graded, reasons measured in the playouts, a summary on top and a new review screen | [zoo.md](zoo.md), [move-review.md](move-review.md) |

## Left out on purpose

- **A neural network (steps 14–16).** The plan had a value network trained by self-play. The playouts turned out good enough: they are calibrated, find 94% of planted blunders and grade a game in about a minute in the browser. A network would have made it faster, not told the player anything new, and it would have needed its own proof that it is no worse.
- **Games from other sites (step 17).** The review reads catan-project's records and nothing else. No other site's games are read, converted or used.
- **A language model explaining the mistakes (step 18).** The reasons come from the rules and the playouts, so each one is a fact that was checked or measured.

## Still open

- **Games of people (set H).** The grades, the accuracy and their thresholds were checked on games between bots. catan-project can collect games of people who agree to it, without their names; once there are enough of them the same checks can run on people. Such games would only be used to measure, never to tune.
