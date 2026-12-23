#pragma once

// The move review (step 13 of the plan): every decision of a player graded
// by how much of their chance to win it gave away against the best move.
//
// A decision is graded the way a golden position is labelled (golden.hpp),
// only with fewer playouts: the moves the searching bot would consider
// (mcts.hpp) plus the move played are narrowed by successive halving, and
// the best of them and the move played get fresh confirmation playouts.
// Every playout draws the hidden cards from what the player could know at
// that moment (HandBelief, belief.hpp), never from the record's true hands,
// so a move is judged on what the player saw, not on what they could not.
//
//   loss   value of the best move - value of the move played, both from the
//          confirmation, in chance to win (0.05 = 5 percentage points)
//   error  the standard error of that difference. Playout i of both moves
//          draws the same hidden cards and dice, so the error comes from the
//          pairs (the spread of won_best[i] - won_played[i]), which is
//          smaller than treating the two values as independent whenever
//          the two moves lead to similar games
//
// The grade:
//   best        the move played is the one the halving ranked first
//   good        the loss is below `inaccuracy`, or within the noise: less
//               than `z` errors above zero, so the playouts cannot tell the
//               two moves apart
//   inaccuracy  loss in [inaccuracy, mistake)
//   mistake     loss in [mistake, blunder)
//   blunder     loss of `blunder` or more
// The thresholds were set on games between bots (docs/move-review.md) and
// are to be checked on games of people (set H of the plan).
//
// Which decisions: the ones the searching bot would search (the turn, the
// robber, the victim, offers it would make) where there is more than one
// move, discards, and answers to offers the player could pay for and nobody
// had taken yet.
// The setup is left out by default: the setup review (setup_review.hpp)
// grades it with far more playouts.
//
// A turn is several decisions, and the playouts of one move let the hard bot
// finish the turn. So a move that is only half of a good plan looks bad when
// the hard bot does not see the other half, although the player went on to
// play it. settle_turns() puts that right: where the player had the next
// move of the same turn too, with no chance in between, the move played is
// worth at least the best of what they could do next, because they could
// still do it (docs/move-review.md, "A turn is judged as a whole").

#include "catan/expert.hpp"
#include "catan/game.hpp"
#include "catan/golden.hpp"
#include "catan/zoo.hpp"

#include <nlohmann/json.hpp>

#include <array>
#include <cstdint>
#include <optional>
#include <span>
#include <string_view>
#include <vector>

namespace cae {

enum class Grade : std::uint8_t { kBest, kGood, kInaccuracy, kMistake, kBlunder };
inline constexpr int kGradeCount = 5;

[[nodiscard]] std::string_view grade_name(Grade g) noexcept;

struct GradeThresholds {
  // Losses in chance to win at which a grade starts.
  double inaccuracy = 0.03;
  double mistake = 0.06;
  double blunder = 0.12;
  double z = 1.96;  // a loss less than z errors above zero is within the noise
};

struct ReviewConfig {
  GoldenConfig label{.first_playouts = 32, .finalists = 2, .confirm_playouts = 800, .seed = 1};
  GradeThresholds thresholds;
  bool setup = false;  // grade the setup too (the setup review does it better)
};

// A decision of a recorded game, with what its player knew.
struct ReviewDecision {
  int state = 0;  // index of the state before the move (ReplayLog: state i is after event i - 1)
  int seat = 0;
  Game game;      // the true state; only `known` of it reaches the playouts
  std::array<Cards, kMaxPlayers> known{};
  TableMemory memory;
  Action played;
  // The next decision of the list is the same player's in the same turn, and
  // nothing was left to chance in between (a roll, a stolen card, a drawn
  // development card, a monopoly).
  bool leads_on = false;
};

// Every decision of `seat` (or of every seat, -1) in the record that the
// review grades, in order. Walks the record once. Throws RecordError like
// table_from_record when the record does not replay.
[[nodiscard]] std::vector<ReviewDecision> review_decisions(const nlohmann::json& record, int seat = -1,
                                                           bool setup = false);

struct MoveReview {
  int state = 0;
  int seat = 0;
  int turn = 0;
  Action played;
  Action best;
  double played_value = 0;
  double best_value = 0;
  double loss = 0;           // best_value - played_value (can be below zero: noise)
  double error = 0;          // paired standard error of the loss
  double error_unpaired = 0; // the same, treating the two values as independent
  Grade grade = Grade::kBest;
  bool within_noise = false; // not best, and the loss is within z errors of zero
  // Share of the confirmation playouts the seat won before its turn was
  // over, after each move: "the best move wins on the spot".
  double best_now = 0;
  double played_now = 0;
  int candidates = 0;
  long long playouts = 0;
  int confirmed = 0;      // confirmation playouts behind each value
  bool leads_on = false;  // as in ReviewDecision
  bool settled = false;   // settle_turns raised the value of the move played
  // What each move leads to: the seat's points at the end of a confirmation
  // playout by source (golden.hpp, PointSource), and each seat's share of wins.
  std::array<double, kPointSourceCount> best_ends{};
  std::array<double, kPointSourceCount> played_ends{};
  std::array<double, kMaxPlayers> best_wins{};
  std::array<double, kMaxPlayers> played_wins{};
};

// The grade of a loss with its error.
[[nodiscard]] Grade grade_of(double loss, double error, bool played_is_best,
                             const GradeThresholds& thresholds) noexcept;

// Grades one decision. The opponents in the playouts are drawn from `pool`
// (the MAP-Elites; empty means hard), the player is the hard bot after its
// move. The same arguments give the same review.
[[nodiscard]] MoveReview review_decision(const ReviewDecision& d, const ReviewConfig& config,
                                         std::span<const ZooBot> pool);

// Settles the decisions of each turn against each other, last one first (see
// the top of this file). `reviews` are the decisions of one player in the
// order of the game. A loss can only fall, so a grade can only get better.
void settle_turns(std::span<MoveReview> reviews, const GradeThresholds& thresholds = {});

// settle_turns for reviews as review_json writes them, an array of one
// player's decisions: the page gets them one by one from its workers.
void settle_turns_json(nlohmann::json& reviews, const GradeThresholds& thresholds = {});

// Why the best move is better, as facts the page puts into words: an object
// {"kind", ...} for an inaccuracy or worse, null otherwise. The first kind
// that applies, in this order:
//
//   wins_now      the best move wins this turn in most playouts, the move
//                 played far less often {best_now, played_now}
//   robber        both moves place the robber: the pips each one blocks,
//                 per seat {best_hex, played_hex, best_blocks[], played_blocks[], leader}
//   victim        both steal: whom {best_victim, played_victim, points[], cards[]}
//   longest_road  the best move takes the Longest Road, the move played does not
//   largest_army  the same for the Largest Army
//   points        the best move scores more points now {best_points, played_points}
//   production    the best move builds where it adds more pips {node, pips, numbers[], played_pips}
//   port          the best move settles on a port of a kind the player has
//                 none of, the move played does not {node, port: "3:1" or a resource}
//   enables       the best move is a trade or a card after which the player
//                 can pay for something the move played cannot {builds[]}
//   road_spot     the best road reaches a new corner to settle on {node, pips, numbers[]}
//   road_length   the best road makes the player's road longer {best_length,
//                 played_length, holder, holder_length}
//   ended_turn    the move played ends the turn, the best move builds or buys
//   dev_card      the best move buys a development card: what the player had
//                 not seen yet {unseen, points, knights, my_knights, holder, holder_knights}
//   discard       the best discard keeps the cards of something {keeps[]}
//   trade         an answer to an offer: what the trade would pay for, and how
//                 many points the player who asked has {accepted, proposer, points, builds[], breaks[]}
//   later         none of the above: the difference shows up later in the game
//
// Every kind but wins_now can carry what the confirmation playouts measured:
//   shift  the source of points that suffers most from the move played:
//          {source, best, played}, the share of playouts that end with the
//          award, or the number of settlements, cities or victory cards
//   rival  the opponent who wins more often after it {seat, best, played}
//
// The facts come from making each move on the true position (the player's
// own moves need nothing hidden). They describe what the moves do; the
// grade itself comes from the playouts alone.
[[nodiscard]] nlohmann::json explain(const ReviewDecision& d, const MoveReview& r);

// A review as JSON: {"state", "seat", "turn", "played", "best", "played_value",
// "best_value", "loss", "error", "grade", "within_noise", "candidates",
// "best_now", "played_now", "confirmed", "leads_on", "settled"}.
[[nodiscard]] nlohmann::json review_json(const MoveReview& r);

// How a player did over a game: decisions per grade and the mean loss
// (losses below zero count as zero).
struct ReviewSummary {
  int decisions = 0;
  std::array<int, kGradeCount> grades{};
  double mean_loss = 0;
};
[[nodiscard]] ReviewSummary summarize(std::span<const MoveReview> reviews);

}  // namespace cae
