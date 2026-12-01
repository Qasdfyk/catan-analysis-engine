#pragma once

// Accuracy: how well a player played a game, as one number from 0 to 100,
// the way lichess turns its analysis into "accuracy" (lila,
// modules/analyse/src/main/AccuracyPercent.scala). Our move review
// (review.hpp) gives what lichess's needs: for every decision, the chance to
// win before it (after the best move) and how much of it the move played
// gave away.
//
// A move: the loss in percentage points of chance to win goes through
// lichess's curve (fitted there to "0 lost scores 100, 10 about 60, 40
// about 20, 80 nothing"):
//
//   accuracy = 103.1668 * exp(-0.04354 * loss_pp) - 3.1669 + 1
//
// clamped to [0, 100]; a loss of zero or less is 100. With the bonus: 5 pp
// lost scores 80.8, 10 pp 64.6, 40 pp 15.9, 80 pp 1.0. The "+ 1" is lichess's
// "uncertainty bonus (due to imperfect analysis)". Ours is noisier than
// Stockfish's: the loss of a move within the noise is about 1.6 pp, which
// costs it about 6 points (docs/move-review.md has the numbers).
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
// first moves reuse the first window. Decisions are the review's: forced
// moves (one legal move) are not in it, the setup is not either.

#include "catan/review.hpp"

#include <optional>
#include <span>

namespace cae {

// The accuracy of one move from its loss in chance to win (0.05 = 5 pp).
[[nodiscard]] double move_accuracy(double loss) noexcept;

struct GameAccuracy {
  double accuracy = 0;  // (weighted + harmonic) / 2, what the page shows
  double weighted = 0;  // mean weighted by volatility
  double harmonic = 0;  // harmonic mean
  int decisions = 0;
};

// The accuracy of one player over a game: `reviews` are that player's
// decisions in the order of the game. Empty when there are none.
[[nodiscard]] std::optional<GameAccuracy> game_accuracy(std::span<const MoveReview> reviews);

}  // namespace cae
