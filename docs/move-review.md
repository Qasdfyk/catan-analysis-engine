# Move review: every decision graded

Step 13 of the plan. Each decision of a player in a finished game gets a grade from **best** to **blunder**, by how much of their chance to win it gave away against the best move, judged only on what that player could see, and a short "why". Code: [`review.hpp`](../include/catan/review.hpp), [`review.cpp`](../src/review.cpp), the tool [`tools/review.cpp`](../tools/review.cpp) (`catan_review`) and the tests in [`tests/review_test.cpp`](../tests/review_test.cpp). On the page: `web/src/grades.ts`, `web/src/why.ts`, `web/src/summary.ts` and `web/src/components/MoveReview.tsx`, see [On the page](#on-the-page).

## How one decision is graded

A review does for every decision what the golden positions of [expert.md](expert.md) do for 1 200 of them, with about a sixth of the playouts:

1. **What the player knew.** The record is walked once, event by event, with the same bookkeeping as the arena and the expert (`apply_record_event` in `expert.hpp`): the table memory, and `HandBelief`, the cards each seat holds for sure as far as this player can tell ([mcts.md](mcts.md)). Every playout draws the hidden cards from that belief (`determinize`). The true hands in the record never reach a playout, so a move is not punished for a card the player could not see. A test replaces every hidden card by another draw that agrees with what the player knew and checks that the review does not change by a single playout.
2. **The candidates.** The moves the searching bot would consider ([mcts.md](mcts.md), `search_candidates`), plus the move played if the bot would not have considered it (an offer).
3. **Successive halving.** Every candidate gets 32 playouts, the better half 64 more, and so on until 2 finalists are left. The move played rides along every round, because it is the one being graded.
4. **Confirmation.** The 2 finalists and the move played get 800 fresh playouts each. The values come from these alone, so the best move is not inflated by the noise that picked it (the winner's curse of [map-elites.md](map-elites.md)).

A playout makes the move, lets the hard bot finish the player's turn and MAP-Elites bots play everyone else to the end. About 2 800 playouts per decision, 0.12 s on 12 threads of an i7-11800H; a seat of a game has some 40 graded decisions, so one player's review takes about 5 s natively.

**Which decisions.** The turn (build, buy, play a card, trade with the bank, end the turn, an offer the bot would make), the robber and the victim, wherever there is more than one move. Answers to offers are graded where the player could pay for the trade and nobody had accepted it yet; an accepted offer that somebody else then got is not a decision, and neither is one the play page declined for the player ([web.md](web.md)). A discard is compared with up to 24 others (`answer_candidates` in `golden.hpp`): the ones that keep the most useful cards, by what they still pay for. The setup is left out by default (`--setup` adds it): the setup review of [setup-review.md](setup-review.md) grades it with ten times the playouts.

## A turn is judged as a whole

A turn is several decisions, and a playout makes only the first of them: the hard bot plays the rest. That blamed moves for what the hard bot failed to do afterwards, even when the player went on to do it. In one real game a city was called a blunder, 44% against 57% for the best move, and the very next position, with that city built, was worth 57%. The city had cost nothing; the hard bot just would not have found the follow-up the player found.

So the decisions of a turn are settled together (`settle_turns` in `review.hpp`). If the player's next graded decision comes in the same turn, and nothing was left to chance in between (no roll, no stolen card, no development card drawn, no monopoly), then the move led to exactly that position, and it is worth at least the best the player could still do there:

    value of the move played = max(its own playouts, value of the best move of the next decision)

The last decision of a turn is settled first and the rest follow backwards, so a plan of four moves is judged by where it ends. A loss can only fall this way, never grow. What the player then failed to do is still counted, once, at the decision where they failed to do it.

On the 80 games of [accuracy.md](accuracy.md#checked-on-games-between-bot-levels-validation-e) (15 331 decisions after the setup), per player and game:

| | set 1, each move alone | set 1, whole turns | set 2, each move alone | set 2, whole turns |
|---|---:|---:|---:|---:|
| inaccuracies | 2.24 | 1.62 | 2.30 | 1.64 |
| mistakes | 1.88 | 1.16 | 1.73 | 1.19 |
| blunders | 1.13 | 0.62 | 0.79 | 0.45 |

So more than four in ten of the blunders were the hard bot's, not the player's. The value taken is the larger of two noisy ones, which errs in the player's favour: a move can come out a little better than the "best" one, and the mean loss printed by `catan_review` is no longer a measure of anything by itself. For an accusation that is the right side to err on. The checks below grade single positions, where there is no turn to settle; `--unsettled` turns settling off.

## Loss, error and grade

    loss = confirmed value of the best move − confirmed value of the move played

in chance to win (0.05 = 5 percentage points). Its error comes from **pairs of playouts**: playout *i* of every move draws the same hidden cards and the same dice, so each playout gives a pair (won with the best move?, won with the move played?), and the error is the standard error of the mean difference of the pairs. On 3 400 graded decisions of hard bots the median paired error is 1.62 pp against 2.04 pp if the two values were treated as independent: the pairs are positively correlated, because two moves of the same position often lead to similar games. That is the same as 1.6 times more playouts for free. (The setup review still uses the independent error, which errs on the safe side.)

| grade | when |
|---|---|
| best | the move played is the one the halving ranked first |
| good | loss below 3 pp, **or within the noise**: less than 1.96 errors above zero |
| inaccuracy | 3 to 6 pp |
| mistake | 6 to 12 pp |
| blunder | 12 pp or more |

Thresholds in percentage points of chance to win, not of a score like chess engines use: the same 5 points matter in any position. They are smaller than the usual chess ones (lichess marks a blunder at 15 points of winning chances out of 50), because a fair four-player start is 25%, not 50%. Why these values is below; they are to be checked on games of people (set H of [plan.md](plan.md)).

## Checked against the golden positions

`catan_review --golden` grades the 300 first non-setup positions of set B the way a review would and compares with their deep labels (17 000 playouts per position):

| | |
|---|---|
| loss of the review − deep loss | −0.43 pp on average, 1.23 pp mean absolute |
| error of a loss | 1.45 pp paired, 1.84 pp independent |
| same grade | 65% |

| deep \ review | best | good | inaccuracy | mistake | blunder |
|---|---:|---:|---:|---:|---:|
| best | 73 | 33 | 3 | 0 | 0 |
| good | 35 | 97 | 5 | 0 | 0 |
| inaccuracy | 3 | 14 | 7 | 2 | 0 |
| mistake | 1 | 3 | 2 | 9 | 1 |
| blunder | 0 | 0 | 0 | 4 | 8 |

- **Best and good are one grade in practice.** Most disagreements are between them: when two finalists are within 2 pp, which one the halving ranks first is a coin toss at either depth. The page shows them together.
- **False alarms are rare.** Of 246 decisions the deep label calls best or good, the review marks 8 (3.3%) as inaccuracy and none as a mistake or a blunder. With none in 246, a false blunder is below 1.2% of such decisions (95% bound), so fewer than 0.5 a game of some 40 decisions; the plan asks for fewer than 1.
- **Big mistakes are found.** All 12 deep blunders come out as mistake or blunder. The inaccuracies are the hard part: 3 to 6 pp is only twice the error of the review.

**A bug found on the way.** A golden position is stored as a board and a snapshot, and the snapshot lists only the development cards left in the deck. Read back, the deck started at card 0, as if nobody had drawn any, so the hidden cards were dealt from a deck with cards nobody had: opponents got victory point cards that did not exist and won the playouts too early. In 23 of 400 positions the best move's value was off by more than 10 pp (0.32 instead of 0.92 in the worst). `game_from_snapshot` now puts the drawn cards back in front of the deck (the full deck minus what is left), and `Golden.AStoredPositionComesBackTheSame` checks that a stored position plays the same playouts as the one in the game; it fails without the fix. Reviews of game records never went through snapshots and are unchanged. The numbers above and below are after the fix; before it, the same grade came out in 60% and one false blunder showed up.

## Planted blunders

`catan_review --golden --plant` replaces the move played in each golden position with the move the deep halving ranked last, and grades it. 400 positions (in 41 of them every move is the worst, so they are skipped):

| deep \ review | best | good | inaccuracy | mistake | blunder |
|---|---:|---:|---:|---:|---:|
| good | 35 | 157 | 9 | 3 | 0 |
| inaccuracy | 5 | 36 | 25 | 11 | 0 |
| mistake | 1 | 4 | 11 | 49 | 4 |
| blunder | 0 | 2 | 1 | 5 | 42 |

Of 50 planted moves the deep label calls blunders, the review marks 47 (94%) a mistake or a blunder; the plan's target is 90%.

The deep loss of a planted move needs care. "The move the halving ranked last" is the minimum of many noisy estimates, from as few as 128 playouts each, so its halving value is too low: a move that drew bad luck in its playouts is more likely to come out last (the loser's curse, the mirror image of the winner's curse of [map-elites.md](map-elites.md)). Taken as the deep value, it made the review look lenient, by 2.7 pp on average, and only 82% of the planted blunders looked caught. So the deep value of a planted move comes from 2 400 fresh playouts on a seed of its own (`fresh_planted` in `tools/review.cpp`, with `play_move` from `golden.hpp`), as the confirmation does for the best move; the review's losses then come out 0.5 pp below the deep ones on average.

## The thresholds, and the hard bot

`catan_review` on every seat of 30 games between four hard bots (4 992 decisions, 14 million playouts, 9.7 minutes on 12 threads):

| | |
|---|---|
| graded best | 32% |
| best or good | 84% |
| mean loss | 2.06 pp a decision |
| loss of the moves not graded best | median 0.4 pp, 90th percentile 8.1 pp, 99th 30.6 pp |
| blunders per player and game | 1.65 (at 12 pp); 2.17 at 10 pp, 1.17 at 15 pp, 0.71 at 20 pp |

The blunders of the hard bot are real more often than not. They sit in decided positions (the best move's chance is 55% at the median blunder, against 25% at the start): the end of a game, where one move wins or loses it. The most common are a road, an offer, a trade with the bank or a settlement where something else wins; in one game a seat at 8 points played a knight with a year of plenty in hand that, by 800 playouts each, would have won it 94% of the time instead of 23%. The hard bot follows rules and has no idea of "this wins now", which is exactly what the searching bot ([mcts.md](mcts.md)) adds.

So 12 pp stays the blunder threshold: the golden positions put the false alarms at about 0.15 a game, well under the plan's 1, and moving it to 15 or 20 would hide decisions that lose a game. Inaccuracy at 3 pp is the lowest the noise allows (twice the median error).

## Why

A grade says how much a move cost, not what was wrong with it. `explain()` in `review.hpp` makes both moves on the true position (the player's own moves need nothing hidden) and returns the first fact that tells them apart, for an inaccuracy or worse; `web/src/why.ts` puts it into one or two sentences. In order:

| kind | when | says, for example |
|---|---|---|
| wins_now | the best move wins this turn in at least half its playouts, the move played in a quarter fewer | "It leads to a win this turn" |
| robber | both move the robber | the pips each hex takes from the leader, the opponents and the player |
| victim | both steal | points and cards of the two victims |
| longest_road, largest_army | the best move takes the award, the move played does not | |
| points | the best move scores more now | |
| production | the best move builds where it collects more pips | the numbers around the corner |
| port | the best settlement is on a port of a kind the player has none of | |
| enables | the best move is a trade or a card, after which the player can pay for something the move played cannot | "It gets you the cards for a city; your move does not" |
| road_spot | the best road reaches a corner to settle on | the corner's numbers |
| road_length | the best road makes the player's road longer | the holder of the Longest Road |
| ended_turn | the move played ends the turn, the best one builds or buys | |
| dev_card | the best move buys a development card | how many victory points and knights the player had not seen |
| discard | both discard | what the kept cards still pay for |
| trade | the answer to an offer | who made it, their points, what the trade would have paid for or cost |
| later | none of the above | only what was measured (below) |

**What the playouts measured.** Many good moves change nothing on the spot, so the 800 confirmation playouts of both moves are also compared by how they end:

- `shift`: the source of points the player ends up with less of after the move played: settlements, cities, the Longest Road, the Largest Army or victory point cards ("After your move you finish with the Longest Road 21% of the time instead of 48%");
- `rival`: the opponent who wins more often after it ("Your move helps Boole most: Boole wins 41% of the time instead of 29%").

The engine gives each only when the difference is clear of the noise.

**What the page says.** A true fact is not always a reason. The page used to print every fact it had, and wrote sentences like "0.8 settlements on average instead of 0.9". Now it gives one reason, or none, and then the grade and the better move stand on their own:

- what the moves do comes first; what the playouts measured is said only when that has nothing to say;
- a measured difference must be big enough to mean something: 10 percentage points for an award, 0.3 of a building or card, 5 points of an opponent's chance to win;
- a better corner needs two pips more, a corner to reach five pips, a longer road must be one short of the Longest Road, and a victim must have more points, or as many points and more cards. Development cards are a reason when one knight takes the Largest Army or a quarter of the unseen cards are victory points.

These limits (`web/src/why.ts`) were set by reading the reasons for 142 inaccuracies and worse in 22 games between bots, not measured. One in eight of them is left without a reason.

A reason states what the moves do or what was counted, never more: the grade comes from the playouts alone, and a template must not claim what they did not measure.

On the same 80 games, over the 1 068 inaccuracies or worse: later 38%, enables 11%, road_spot 10%, trade 10%, robber 9%, road_length 7%, ended_turn 5%, dev_card 5%, the rest 5%. "Later" used to mean that the review had nothing to say. Now all but one of those have a measured fact to give.

## On the page

The review grades every decision of one player in Web Workers (`grades.ts`, `grades-worker.ts`), each worker one decision at a time with catan_review's budget and seed (`reviewDecisionsJson` and `reviewMove` in `wasm/bindings.cpp`), while the chance curve and the setup review run alongside: about a minute for a long game on a laptop. The page settles the turns with the engine's own code (`settleReviews`), and holds a grade back while the next decision of the same turn is still being graded, so a mark never changes once it is shown. What the page shows:

- **a summary on top**: the result, how many decisions were good, the dice against the moves, the turn that moved the player's chance the most, and the three decisions that cost the most, the opening settlements among them, each a click from the board. A corner is shown as the number tokens around it on the colours of their terrain;
- **the move next to the board**: what happened, its grade, both chances, the better move and why; the better move is drawn dashed on the board, and two buttons jump between mistakes. The review opens on the costliest decision, once everything is graded and unless the visitor is already looking around;
- a mark in the move list (✓ for best and good together, ?! inaccuracy, ? mistake, ?? blunder) and on the chance curve for inaccuracies and worse.

A player's grades are kept while the page stays open, so switching to another player and back does not start over. `scripts/check.sh` compares the module with the native build on a whole seat of a game (`web/scripts/review-node.mjs`, the same "review checksum" as `catan_review`), settling and "why" included.

The start page shows the example game's grades computed ahead (`web/scripts/review-example.mjs`): those of Grace, a bot that ended its turn on 8 points with the winning trade in hand. The review page opens the same example from the same file, so it is there at once.

[accuracy.md](accuracy.md) folds the same losses into one score per player. The page does not show it.

## What this does not tell

- **The values are chances against elites,** played out by the hard bot for the player. A move that suits a human plan the hard bot would not follow is valued as the hard bot would play it on.
- **A plan the player dropped.** Settling uses what the player did next. A first move that only makes sense with a follow-up the player then missed is graded on what the hard bot makes of it.
- **Table talk.** An answer to an offer is graded on the cards and the position, not on what it does to the mood at the table.
- **Games of bots.** The thresholds and checks above are measured on bots. How people's grades look is still open ([plan.md](plan.md#still-open)).

## Running it

```bash
build/release/tools/catan_review --seat 0 --out review.jsonl game.json
build/release/tools/catan_review --threads 16 records/*.json
zcat data/golden-b.jsonl.gz > golden-b.jsonl
build/release/tools/catan_review --golden golden-b.jsonl --limit 300
build/release/tools/catan_review --golden golden-b.jsonl --plant --limit 400
node web/scripts/review-node.mjs --seat 0 tests/data/zoo-game-00088.json   # the same in WebAssembly
```

The summary groups players by the first word of their name in the record ("hard 2" is "hard"), so a tournament of catan-project with `-levels easy,medium,hard,expert -records DIR` gives one row per level. `--out` writes one line of JSON per decision: the move played and the best one, both values, the loss with its error, the grade, whether it is within the noise, and "why". The summary starts with a "review checksum" of every review, which `scripts/check.sh` compares with the WebAssembly module.
