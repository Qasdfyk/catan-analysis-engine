#pragma once

// Golden positions (set B of docs/benchmarks.md): decisions from real games
// of the platform, each labelled once by a deep Monte Carlo analysis and
// frozen. Step 13 (grading moves) is checked against them: the chance to win of a position, and how much each move loses
// against the best one.
//
// A label is the chance to win after each move the searching bot would
// consider (mcts.hpp, search_candidates; answer_candidates below for the
// answers it does not search), measured the way the setup review
// measures corners (setup_review.hpp):
//
//   halving   every move gets `first_playouts` playouts, the better half
//             twice as many more, and so on until `finalists` are left
//   confirm   every finalist and the move played get `confirm_playouts`
//             fresh playouts; their values come from these alone, so the
//             best move's value is not inflated by the noise that chose it
//
// One playout of a move: draw the hidden cards from what the seat knows
// (determinize, belief.hpp), make the move, and let zoo bots play the game
// out: the hard bot for the seat (it finishes the turn), a bot drawn from
// `pool` for each opponent. Playout i draws the same hidden cards and the
// same chance for every move, so two moves are compared on the same
// futures as far as the moves let them stay alike.

#include "catan/belief.hpp"
#include "catan/game.hpp"
#include "catan/winrate.hpp"
#include "catan/zoo.hpp"

#include <nlohmann/json.hpp>

#include <array>
#include <cstdint>
#include <optional>
#include <span>
#include <vector>

namespace cae {

struct GoldenConfig {
  int first_playouts = 128;  // per move in the first halving round; doubles every round
  int finalists = 3;         // halving stops at this many (plus the move played)
  int confirm_playouts = 2400;
  std::uint64_t seed = 1;
};

// Where points come from.
enum class PointSource : std::uint8_t { kSettlements, kCities, kLongestRoad, kLargestArmy, kVictoryCards };
inline constexpr int kPointSourceCount = 5;

struct GoldenMove {
  Action action;
  WinCounts halving;
  WinCounts confirm;  // finalists and the move played only
  // Playout by playout of the confirmation: 1 where the seat won. Playout i
  // of every move draws the same hidden cards and chance, so two moves can
  // be compared pair by pair (review.cpp uses it for the error of a loss).
  std::vector<std::uint8_t> confirm_won;
  // Confirmation playouts the seat won before its turn was over: the move
  // wins on the spot (review.cpp's "why" uses it).
  int confirm_now = 0;
  bool finalist = false;
  // What the seat's points were made of when the confirmation playouts
  // ended, summed over them (review.cpp's "why" says what a move leads to).
  std::array<int, kPointSourceCount> confirm_points{};
};

struct GoldenLabel {
  std::vector<GoldenMove> moves;  // in the order of search_candidates
  int best = -1;    // the finalist ranked first by the halving
  int played = -1;  // the move the player made, -1 if none or not a candidate
  long long playouts = 0;
};

// The answers of a seat that is not on its turn, or owes a discard: accept
// or decline an open offer it can pay for, or every way to discard (at most
// kDiscardsConsidered, the ones that leave the seat closest to building).
// Empty where the seat has no such choice. The search leaves these to its
// zoo bot, so search_candidates does not list them.
inline constexpr int kDiscardsConsidered = 24;
[[nodiscard]] std::vector<Action> answer_candidates(const Game& game, int seat);

// Labels the decision of `seat` in `truth`, seen with `known`
// (HandBelief::known[seat]) and the table memory. `played` is the move made
// in the game; it is added to the moves when the search would not consider
// it (an offer the hard bot would not make), and it always gets the
// confirmation playouts.
[[nodiscard]] GoldenLabel label_position(const Game& truth, int seat, const std::array<Cards, kMaxPlayers>& known,
                                         const TableMemory& memory, const std::optional<Action>& played,
                                         const GoldenConfig& config, std::span<const ZooBot> pool);

// `count` playouts of one move from playout index `first` on, the way
// label_position plays them (the same draws for the same index and seed).
// The planted blunders of catan_review value their move with it, on
// playouts the halving that picked the move never saw.
[[nodiscard]] GoldenMove play_move(const Game& truth, int seat, const std::array<Cards, kMaxPlayers>& known,
                                   const TableMemory& memory, const Action& action, int first, int count,
                                   std::uint64_t seed, std::span<const ZooBot> pool);

// The value of a move: its confirmation if it has one, else the halving.
[[nodiscard]] double golden_value(const GoldenMove& m, int seat) noexcept;

// The table memory as JSON and back, for positions stored without a game.
[[nodiscard]] nlohmann::json memory_json(const TableMemory& memory);
[[nodiscard]] TableMemory memory_from_json(const nlohmann::json& j);

}  // namespace cae
