#pragma once

// Accuracy: how well a player played a game, as one number from 0 to 100,
// the way lichess turns its analysis into "accuracy" (lila,
// modules/analyse/src/main/AccuracyPercent.scala), with one change. Our move
// review (review.hpp) gives what lichess's needs: for every decision, the
// chance to win before it (after the best move) and how much of it the move
// played gave away.
//
// The change: the loss is taken relative to the chance the player had,
//
//   relative loss = 0.25 * loss / max(chance, 0.02)
//
// so giving away half of one's chance costs 12.5 pp whether the chance was
// 60% or 6%, the size of a loss at the start of a game of four. With the
// loss in pp as it is, a player who falls behind early has little left to
// lose and scores high for the rest of the game: on 40 games of easy,
// medium, hard and expert bots the plain formula ranked hard last and gave
// the winners a lower accuracy than the others (docs/accuracy.md).
//
// A move: the relative loss in percentage points goes through lichess's
// curve (fitted there to "0 lost scores 100, 10 about 60, 40
// about 20, 80 nothing"):
//
//   accuracy = 103.1668 * exp(-0.04354 * loss_pp) - 3.1669 + 1
//
// clamped to [0, 100]; a loss of zero or less is 100. With the bonus: 5 pp
// lost scores 80.8, 10 pp 64.6, 40 pp 15.9, 80 pp 1.0. The "+ 1" is lichess's
// "uncertainty bonus (due to imperfect analysis)". Ours is noisier than
// Stockfish's, and a loss below zero (noise in the player's favour) scores
// 100 while one above zero costs: moves graded best or good average about 99.
//
// A game: the mean of two means of the move accuracies, as lichess does:
//   - weighted by volatility: each move weighs the standard deviation of the
//     player's chance to win over a window of decisions around it, clamped
//     to [0.5, 12] pp, so moves where the game was swinging count more than
//     moves in a quiet or decided game;
//   - harmonic (each value at least 1): one blunder pulls it down far more
//     than the arithmetic mean, so a game with a few bad moves cannot hide
//     them behind many easy ones.
//
// The chance series is the player's own, one point per graded decision
// (before it) and one after the last move; lichess's is the whole game, both
// colours. The window is a tenth of the decisions, from 2 to 8, and the
// first moves reuse the first window. Decisions are the review's, so forced
// moves (one legal move) are not in it. The two settlements of the setup
// belong in it, as the first two decisions; whoever calls this puts them
// there (the page takes them from the setup review). Decisions made with less
// than a 2% chance to win are left out: whatever a player who is out of the
// game does costs nothing, and dozens of such perfect moves would bury the
// mistakes that got them there.

#include "catan/review.hpp"

#include <optional>
#include <span>

namespace cae {

inline constexpr double kAccuracyBaseline = 0.25;  // the chance of a seat of four at the start
inline constexpr double kAccuracyFloor = 0.02;     // decisions with less are left out

// The loss relative to the chance the player had, both in chance to win.
[[nodiscard]] double relative_loss(double loss, double chance) noexcept;

// The accuracy of one move from its (relative) loss in chance to win (0.05 = 5 pp).
[[nodiscard]] double move_accuracy(double loss) noexcept;

struct GameAccuracy {
  double accuracy = 0;  // (weighted + harmonic) / 2, what the page shows
  double weighted = 0;  // mean weighted by volatility
  double harmonic = 0;  // harmonic mean
  int decisions = 0;
};

// The accuracy of one player over a game: `reviews` are that player's
// decisions in the order of the game. Empty when none of them counts.
[[nodiscard]] std::optional<GameAccuracy> game_accuracy(std::span<const MoveReview> reviews);

}  // namespace cae
