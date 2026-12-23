#include "catan/golden.hpp"

#include "catan/mcts.hpp"
#include "catan/rng.hpp"

#include <algorithm>
#include <bit>
#include <numeric>

namespace cae {

namespace {

using json = nlohmann::json;

constexpr std::size_t at(int i) noexcept { return static_cast<std::size_t>(i); }

constexpr std::uint64_t mix(std::uint64_t a, std::uint64_t b) noexcept {
  return a * 0x9e3779b97f4a7c15ULL + b + 0x632be59bd9b4e019ULL;
}

// Playout indices of the confirmation, far above those of the halving.
constexpr int kConfirmFirst = 1 << 24;

// Playouts first .. first + count - 1 of move m into `into`; with `confirm`
// also m's playout-by-playout record. `memory` is already synced. Answers
// the number of playouts.
int play_into(const Game& truth, int seat, const std::array<Cards, kMaxPlayers>& known, const TableMemory& memory,
              GoldenMove& m, int first, int count, std::uint64_t seed, std::span<const ZooBot> pool,
              WinCounts& into, bool confirm) {
  const ZooBot hard = hard_bot();
  for (int i = first; i < first + count; ++i) {
    Rng rng(mix(seed, static_cast<std::uint64_t>(i)));
    ZooTable t;
    t.game = determinize(truth, seat, known, rng);
    t.memory = memory;
    for (int s = 0; s < t.game.player_count; ++s) {
      t.bots[at(s)] = s == seat || pool.empty() ? hard : pool[at(rng.below(static_cast<int>(pool.size())))];
    }
    int winner = -1;
    if (apply_action(t.game, seat, m.action, rng) == Error::kNone) {
      t.memory.record(seat, m.action);
      winner = t.game.game_over ? t.game.winner : play_out_zoo(t, rng).winner;
    }
    // else: not legal in this draw (it cannot happen for the seat's own
    // moves, which depend only on what it sees); counts as not won.
    ++into.playouts;
    if (confirm) {
      m.confirm_won.push_back(winner == seat ? 1 : 0);
      // turn_number counts turns ended: unchanged means the seat won in the
      // turn of the move.
      if (winner == seat && t.game.turn_number == truth.turn_number) ++m.confirm_now;
      const Player& p = t.game.players[at(seat)];
      const auto vp = static_cast<std::size_t>(DevCard::kVictoryPoint);
      m.confirm_points[0] += std::popcount(p.settlements);
      m.confirm_points[1] += 2 * std::popcount(p.cities);
      m.confirm_points[2] += t.game.longest_road == seat ? 2 : 0;
      m.confirm_points[3] += t.game.largest_army == seat ? 2 : 0;
      m.confirm_points[4] += p.dev_cards[vp] + p.new_dev_cards[vp];
    }
    if (winner >= 0) {
      ++into.wins[at(winner)];
    } else {
      ++into.unfinished;
    }
  }
  return count;
}

}  // namespace

std::vector<Action> answer_candidates(const Game& game, int seat) {
  std::vector<Action> out;
  if (game.game_over) return out;
  const Cards& hand = game.players[at(seat)].resources;
  const TradeOffer& offer = game.offer;
  if (const int owed = game.pending_discards[at(seat)]; owed > 0) {
    // Every hand of `owed` cards out of this one.
    Action a;
    a.kind = ActionKind::kDiscard;
    const auto pick = [&](const auto& self, std::size_t r, int left) -> void {
      if (r + 1 == hand.size()) {
        if (left > hand[r]) return;
        a.give[r] = left;
        out.push_back(a);
        return;
      }
      for (int n = 0; n <= std::min(left, static_cast<int>(hand[r])); ++n) {
        a.give[r] = n;
        self(self, r + 1, left - n);
      }
    };
    pick(pick, 0, owed);
    if (static_cast<int>(out.size()) > kDiscardsConsidered) {
      const auto far = [&](const Action& d) {
        // Cards missing to the closest building, then to all of them.
        int closest = 99;
        int all = 0;
        for (const Cards* price : {&kCityCost, &kSettlementCost, &kDevCardCost, &kRoadCost}) {
          const Cards& cost = *price;
          int miss = 0;
          for (std::size_t r = 0; r < hand.size(); ++r) miss += std::max(0, cost[r] - (hand[r] - d.give[r]));
          if (price != &kRoadCost) closest = std::min(closest, miss);
          all += miss;
        }
        return 100 * closest + all;
      };
      std::stable_sort(out.begin(), out.end(), [&](const Action& a1, const Action& a2) { return far(a1) < far(a2); });
      out.resize(kDiscardsConsidered);
    }
    return out;
  }
  if (offer.open && offer.proposer != seat && ((offer.accepted | offer.declined) >> seat & 1U) == 0) {
    for (std::size_t r = 0; r < hand.size(); ++r) {
      if (hand[r] < offer.get[r]) return out;
    }
    for (const bool accept : {true, false}) {
      Action a;
      a.kind = ActionKind::kRespondTrade;
      a.accept = accept;
      out.push_back(a);
    }
  }
  return out;
}

GoldenMove play_move(const Game& truth, int seat, const std::array<Cards, kMaxPlayers>& known,
                     const TableMemory& memory, const Action& action, int first, int count, std::uint64_t seed,
                     std::span<const ZooBot> pool) {
  TableMemory synced = memory;
  synced.sync(truth);
  GoldenMove m;
  m.action = action;
  m.finalist = true;
  play_into(truth, seat, known, synced, m, first, count, seed, pool, m.confirm, true);
  return m;
}

double golden_value(const GoldenMove& m, int seat) noexcept {
  return m.confirm.playouts > 0 ? m.confirm.share(seat) : m.halving.share(seat);
}

GoldenLabel label_position(const Game& truth, int seat, const std::array<Cards, kMaxPlayers>& known,
                           const TableMemory& memory, const std::optional<Action>& played,
                           const GoldenConfig& config, std::span<const ZooBot> pool) {
  GoldenLabel label;
  const ZooBot hard = hard_bot();
  TableMemory synced = memory;
  synced.sync(truth);
  const std::optional<Action> zoo_move = zoo_decide(truth, seat, hard, synced);
  const auto add = [&](const Action& a) {
    GoldenMove m;
    m.action = a;
    label.moves.push_back(std::move(m));
  };
  for (const Action& a : search_candidates(truth, seat, zoo_move)) add(a);
  if (label.moves.empty()) {
    for (const Action& a : answer_candidates(truth, seat)) add(a);
  }
  if (played) {
    const auto it = std::find_if(label.moves.begin(), label.moves.end(),
                                 [&](const GoldenMove& m) { return m.action == *played; });
    if (it == label.moves.end()) add(*played);
    label.played = static_cast<int>(std::find_if(label.moves.begin(), label.moves.end(),
                                                 [&](const GoldenMove& m) { return m.action == *played; }) -
                                    label.moves.begin());
  }
  if (label.moves.empty()) return label;

  // Playouts first .. first + count - 1 of one move.
  const auto play = [&](GoldenMove& m, int first, int count, WinCounts& into, bool confirm = false) {
    label.playouts += play_into(truth, seat, known, synced, m, first, count, config.seed, pool, into, confirm);
  };
  const auto value = [&](int i) { return label.moves[at(i)].halving.share(seat); };
  const auto better = [&](int a, int b) { return value(a) != value(b) ? value(a) > value(b) : a < b; };

  // Halving among the contenders; the move played rides along in every
  // round and is never dropped, since it is the one a review grades.
  std::vector<int> contenders;
  for (int i = 0; i < static_cast<int>(label.moves.size()); ++i) {
    if (i != label.played) contenders.push_back(i);
  }
  int first = 0;
  int count = config.first_playouts;
  while (true) {
    for (const int i : contenders) play(label.moves[at(i)], first, count, label.moves[at(i)].halving);
    if (label.played >= 0) play(label.moves[at(label.played)], first, count, label.moves[at(label.played)].halving);
    first += count;
    std::sort(contenders.begin(), contenders.end(), better);
    if (static_cast<int>(contenders.size()) <= config.finalists) break;
    contenders.resize(at(std::max(config.finalists, static_cast<int>(contenders.size()) / 2)));
    count *= 2;
  }
  std::vector<int> alive = contenders;
  if (label.played >= 0) alive.push_back(label.played);
  std::sort(alive.begin(), alive.end(), better);
  for (std::size_t k = 0; k < alive.size(); ++k) {
    const int i = alive[k];
    if (static_cast<int>(k) < config.finalists || i == label.played) {
      label.moves[at(i)].finalist = true;
      GoldenMove& m = label.moves[at(i)];
      play(m, kConfirmFirst, config.confirm_playouts, m.confirm, true);
    }
  }
  label.best = alive.front();
  return label;
}

json memory_json(const TableMemory& m) {
  json built = json::array();
  for (int i = 0; i < m.built_count; ++i) built.push_back(m.built[at(i)]);
  json accepted = json::array();
  for (const auto a : m.accepted) accepted.push_back(a);
  return {{"turn", m.turn},
          {"offers_made", m.offers_made},
          {"accepted", accepted},
          {"accepted_count", m.accepted_count},
          {"built", built}};
}

TableMemory memory_from_json(const json& j) {
  TableMemory m;
  m.turn = j.at("turn").get<int>();
  m.offers_made = j.at("offers_made").get<int>();
  for (std::size_t i = 0; i < m.accepted.size(); ++i) m.accepted[i] = j.at("accepted").at(i).get<std::int8_t>();
  m.accepted_count = j.at("accepted_count").get<int>();
  for (const json& n : j.at("built")) m.built[at(m.built_count++)] = n.get<std::int8_t>();
  return m;
}

}  // namespace cae
