#include "catan/review.hpp"

#include "catan/mcts.hpp"
#include "catan/record.hpp"
#include "catan/belief.hpp"
#include "catan/bits.hpp"
#include "catan/rng.hpp"
#include "catan/topology.hpp"

#include <algorithm>
#include <bit>
#include <cmath>

namespace cae {

namespace {

using json = nlohmann::json;

constexpr std::size_t at(int i) noexcept { return static_cast<std::size_t>(i); }

// Standard error of the mean of x[i] - y[i] over the pairs.
double paired_error(const std::vector<std::uint8_t>& x, const std::vector<std::uint8_t>& y) noexcept {
  const std::size_t n = std::min(x.size(), y.size());
  if (n < 2) return 0;
  double sum = 0;
  double squares = 0;
  for (std::size_t i = 0; i < n; ++i) {
    const double d = static_cast<double>(x[i]) - static_cast<double>(y[i]);
    sum += d;
    squares += d * d;
  }
  const double count = static_cast<double>(n);
  const double mean = sum / count;
  const double variance = (squares - count * mean * mean) / (count - 1);
  return std::sqrt(std::max(variance, 0.0) / count);
}

double binomial_variance(const WinCounts& w, int seat) noexcept {
  if (w.playouts == 0) return 0;
  const double p = w.share(seat);
  return p * (1 - p) / w.playouts;
}

// How many of the 36 rolls of two dice give `number` (0 for the desert).
constexpr int pips(int number) noexcept { return number < 2 || number > 12 || number == 7 ? 0 : 6 - std::abs(7 - number); }

// Pips the robber on `hex` takes from each seat: the hex's pips once per
// settlement and twice per city on its corners.
std::array<int, kMaxPlayers> blocked(const Game& g, int hex) {
  std::array<int, kMaxPlayers> out{};
  if (hex < 0 || hex >= kHexCount) return out;
  const int p = pips(g.board.number[at(hex)]);
  for (int s = 0; s < g.player_count; ++s) {
    const Player& pl = g.players[at(s)];
    const NodeMask corners = kTopology.hex_node_mask[at(hex)];
    out[at(s)] = p * (std::popcount(pl.settlements & corners) + 2 * std::popcount(pl.cities & corners));
  }
  return out;
}

// The pips a building on `node` collects, and the numbers around it.
int node_pips(const Game& g, int node, json* numbers = nullptr) {
  int total = 0;
  for (const std::int8_t h : kTopology.node_hexes[at(node)]) {
    if (h < 0) continue;
    const int n = g.board.number[at(h)];
    if (n == 0) continue;
    total += pips(n);
    if (numbers != nullptr) numbers->push_back(n);
  }
  return total;
}

// The opponent of `seat` with the most points in sight, -1 if none.
int leader_of(const Game& g, int seat) {
  int leader = -1;
  for (int s = 0; s < g.player_count; ++s) {
    if (s == seat) continue;
    if (leader < 0 || g.visible_points(s) > g.visible_points(leader)) leader = s;
  }
  return leader;
}

// The position after `seat` makes `a`; chance (a steal) from a fixed seed,
// so the same review gives the same facts.
Game after(const Game& g, int seat, const Action& a) {
  Game next = g;
  Rng rng(1);
  (void)apply_action(next, seat, a, rng);
  return next;
}

// What `seat` can pay for and place right now, as names.
json affordable(const Game& g, int seat) {
  json out = json::array();
  if (g.legal_cities(seat) != 0) out.push_back("city");
  if (g.legal_settlements(seat) != 0) out.push_back("settlement");
  if (g.can_buy_dev_card(seat)) out.push_back("development card");
  if (g.legal_roads(seat).any()) out.push_back("road");
  return out;
}

// Corners where `seat` could settle if it had the cards: the reach of its roads.
NodeMask settle_spots(const Game& g, int seat) {
  if (g.phase != Phase::kMain || g.current != seat) return 0;
  Game rich = g;
  for (std::size_t r = 0; r < kSettlementCost.size(); ++r) {
    rich.players[at(seat)].resources[r] = static_cast<std::int8_t>(std::max<int>(rich.players[at(seat)].resources[r], kSettlementCost[r]));
  }
  return rich.legal_settlements(seat);
}

// The port at a corner: 0 for 3:1, 1 + resource for 2:1, -1 for none.
int port_at(const Game& g, int node) {
  for (int i = 0; i < g.board.port_count; ++i) {
    if (contains(g.board.ports[at(i)].nodes, node)) return static_cast<int>(g.board.ports[at(i)].type);
  }
  return -1;
}

// Whether `seat` already trades at a port of this type.
bool has_port(const Game& g, int seat, int type) {
  for (int i = 0; i < g.board.port_count; ++i) {
    const Port& p = g.board.ports[at(i)];
    if (static_cast<int>(p.type) == type && (p.nodes & g.players[at(seat)].buildings()) != 0) return true;
  }
  return false;
}

// Whether `played` is one of several answers `seat` could give now. Once
// someone has taken an offer, the trade is theirs whatever the others say.
bool answers(const Game& g, int seat, const Action& played) {
  if (played.kind == ActionKind::kRespondTrade && g.offer.accepted != 0) return false;
  return (played.kind == ActionKind::kRespondTrade || played.kind == ActionKind::kDiscard) &&
         answer_candidates(g, seat).size() > 1;
}

// What a hand pays for, as names; the board may still have no place for it.
json pays_for(const Cards& hand) {
  json out = json::array();
  const auto covers = [&](const Cards& cost) {
    for (std::size_t r = 0; r < hand.size(); ++r) {
      if (hand[r] < cost[r]) return false;
    }
    return true;
  };
  if (covers(kCityCost)) out.push_back("city");
  if (covers(kSettlementCost)) out.push_back("settlement");
  if (covers(kDevCardCost)) out.push_back("development card");
  if (covers(kRoadCost)) out.push_back("road");
  return out;
}

// The names in `a` that are not in `b`.
json without(const json& a, const json& b) {
  json out = json::array();
  for (const json& x : a) {
    if (std::find(b.begin(), b.end(), x) == b.end()) out.push_back(x);
  }
  return out;
}

// What the playouts say the move played costs (see explain in review.hpp).
void add_measured(json& why, const MoveReview& r, int players) {
  static constexpr std::array<const char*, kPointSourceCount> kNames = {"settlements", "cities", "longest_road",
                                                                        "largest_army", "victory_cards"};
  static constexpr std::array<double, kPointSourceCount> kEach = {1, 2, 2, 2, 1};  // points for one of them
  int most = 0;
  for (int i = 1; i < kPointSourceCount; ++i) {
    if (r.best_ends[at(i)] - r.played_ends[at(i)] > r.best_ends[at(most)] - r.played_ends[at(most)]) most = i;
  }
  if (r.best_ends[at(most)] - r.played_ends[at(most)] >= 0.1) {
    why["shift"] = {{"source", kNames[at(most)]},
                    {"best", r.best_ends[at(most)] / kEach[at(most)]},
                    {"played", r.played_ends[at(most)] / kEach[at(most)]}};
  }
  int rival = -1;
  for (int s = 0; s < players; ++s) {
    if (s == r.seat) continue;
    const auto gain = [&](int o) { return r.played_wins[at(o)] - r.best_wins[at(o)]; };
    if (rival < 0 || gain(s) > gain(rival)) rival = s;
  }
  if (rival >= 0 && r.played_wins[at(rival)] - r.best_wins[at(rival)] >= 0.02) {
    why["rival"] = {{"seat", rival}, {"best", r.best_wins[at(rival)]}, {"played", r.played_wins[at(rival)]}};
  }
}

bool builds(ActionKind k) noexcept {
  return k == ActionKind::kBuildSettlement || k == ActionKind::kUpgradeCity || k == ActionKind::kBuildRoad ||
         k == ActionKind::kBuyDevCard;
}

}  // namespace

std::string_view grade_name(Grade g) noexcept {
  switch (g) {
    case Grade::kBest: return "best";
    case Grade::kGood: return "good";
    case Grade::kInaccuracy: return "inaccuracy";
    case Grade::kMistake: return "mistake";
    case Grade::kBlunder: return "blunder";
  }
  return "?";
}

std::vector<ReviewDecision> review_decisions(const json& record, int seat, bool setup) {
  std::vector<ReviewDecision> out;
  TablePosition p;
  p.game = game_from_record(record);
  // Per seat, its last decision with nothing left to chance since; -1 none.
  std::array<int, kMaxPlayers> open{};
  open.fill(-1);
  if (!record.contains("events") || !record["events"].is_array()) throw RecordError("record has no events");
  for (const json& event : record["events"]) {
    const Game& g = p.game;
    const int actor = event.value("seat", -1);
    const std::optional<Action> played = action_from_event(event);
    if (!g.game_over && actor >= 0 && actor < g.player_count && (seat < 0 || actor == seat) &&
        (setup || g.phase != Phase::kSetup)) {
      const bool own_turn = searched_decision(g, actor);
      if (played && (own_turn ? search_candidates(g, actor, std::nullopt).size() > 1 : answers(g, actor, *played))) {
        p.memory.sync(g);
        ReviewDecision d{p.events, actor, g, p.belief.known[at(actor)], p.memory, *played, false};
        if (g.offer.open) {
          // Who made an offer or took it has shown the cards for it.
          for (int s = 0; s < g.player_count; ++s) {
            const bool took = (g.offer.accepted >> s & 1U) != 0;
            if (s == actor || (s != g.offer.proposer && !took)) continue;
            const Cards& shown = took ? g.offer.get : g.offer.give;
            for (std::size_t r = 0; r < shown.size(); ++r) d.known[at(s)][r] = std::max(d.known[at(s)][r], shown[r]);
          }
        }
        // The turn this seat is in the middle of goes on with this decision.
        int& before = open[at(actor)];
        if (before >= 0 && own_turn && out[at(before)].game.turn_number == g.turn_number) out[at(before)].leads_on = true;
        before = own_turn ? static_cast<int>(out.size()) : -1;
        out.push_back(std::move(d));
      }
    }
    if (played && (played->kind == ActionKind::kRollDice || played->kind == ActionKind::kSteal ||
                   played->kind == ActionKind::kBuyDevCard || played->kind == ActionKind::kPlayMonopoly)) {
      open.fill(-1);
    }
    apply_record_event(p, event);
  }
  return out;
}

Grade grade_of(double loss, double error, bool played_is_best, const GradeThresholds& t) noexcept {
  if (played_is_best) return Grade::kBest;
  if (loss < t.z * error || loss < t.inaccuracy) return Grade::kGood;
  if (loss < t.mistake) return Grade::kInaccuracy;
  if (loss < t.blunder) return Grade::kMistake;
  return Grade::kBlunder;
}

MoveReview review_decision(const ReviewDecision& d, const ReviewConfig& config, std::span<const ZooBot> pool) {
  const GoldenLabel label = label_position(d.game, d.seat, d.known, d.memory, d.played, config.label, pool);
  MoveReview r;
  r.state = d.state;
  r.seat = d.seat;
  r.turn = d.game.turn_number;
  r.played = d.played;
  r.candidates = static_cast<int>(label.moves.size());
  r.playouts = label.playouts;
  if (label.best < 0 || label.played < 0) {
    r.best = d.played;
    return r;
  }
  const GoldenMove& best = label.moves[at(label.best)];
  const GoldenMove& played = label.moves[at(label.played)];
  r.best = best.action;
  r.best_value = golden_value(best, d.seat);
  r.played_value = golden_value(played, d.seat);
  const bool same = label.best == label.played;
  if (!same) {
    r.loss = r.best_value - r.played_value;
    r.error = paired_error(best.confirm_won, played.confirm_won);
    r.error_unpaired = std::sqrt(binomial_variance(best.confirm, d.seat) + binomial_variance(played.confirm, d.seat));
  }
  const auto now = [](const GoldenMove& m) {
    return m.confirm.playouts > 0 ? static_cast<double>(m.confirm_now) / m.confirm.playouts : 0.0;
  };
  r.best_now = now(best);
  r.played_now = now(played);
  r.grade = grade_of(r.loss, r.error, same, config.thresholds);
  r.within_noise = !same && r.loss < config.thresholds.z * r.error;
  r.confirmed = best.confirm.playouts;
  r.leads_on = d.leads_on;
  const auto ends = [&](const GoldenMove& m, auto& points, auto& wins) {
    const double n = std::max(1, m.confirm.playouts);
    for (std::size_t i = 0; i < points.size(); ++i) points[i] = m.confirm_points[i] / n;
    for (int s = 0; s < d.game.player_count; ++s) wins[at(s)] = m.confirm.share(s);
  };
  ends(best, r.best_ends, r.best_wins);
  ends(played, r.played_ends, r.played_wins);
  return r;
}

void settle_turns(std::span<MoveReview> reviews, const GradeThresholds& t) {
  const auto variance = [](double p, int n) { return n > 0 ? p * (1 - p) / n : 0.0; };
  for (std::size_t i = reviews.size(); i-- > 1;) {
    const MoveReview& next = reviews[i];
    MoveReview& r = reviews[i - 1];
    if (!r.leads_on || r.confirmed == 0 || next.confirmed == 0) continue;
    // `next` is settled already: the best the player could still do.
    const double still = std::max(next.best_value, next.played_value);
    if (still <= r.played_value) continue;
    r.settled = true;
    r.played_value = still;
    if (r.grade == Grade::kBest) {
      r.best_value = still;
      continue;
    }
    r.loss = r.best_value - still;
    r.error = std::sqrt(variance(r.best_value, r.confirmed) + variance(still, next.confirmed));
    r.within_noise = r.loss < t.z * r.error;
    // Two noisy values: never a worse grade than before.
    r.grade = std::min(r.grade, grade_of(r.loss, r.error, false, t));
  }
}

void settle_turns_json(json& reviews, const GradeThresholds& t) {
  std::vector<MoveReview> list;
  for (const json& j : reviews) {
    MoveReview r;
    r.played_value = j.at("played_value").get<double>();
    r.best_value = j.at("best_value").get<double>();
    r.loss = j.at("loss").get<double>();
    r.error = j.at("error").get<double>();
    r.within_noise = j.at("within_noise").get<bool>();
    r.confirmed = j.at("confirmed").get<int>();
    r.leads_on = j.at("leads_on").get<bool>();
    for (int g = 0; g < kGradeCount; ++g) {
      if (j.at("grade") == grade_name(static_cast<Grade>(g))) r.grade = static_cast<Grade>(g);
    }
    list.push_back(r);
  }
  settle_turns(list, t);
  for (std::size_t i = 0; i < list.size(); ++i) {
    const MoveReview& r = list[i];
    if (!r.settled) continue;
    json& j = reviews[i];
    j["played_value"] = r.played_value;
    j["best_value"] = r.best_value;
    j["loss"] = r.loss;
    j["error"] = r.error;
    j["within_noise"] = r.within_noise;
    j["grade"] = grade_name(r.grade);
    j["settled"] = true;
    if (r.grade < Grade::kInaccuracy) j["why"] = nullptr;
  }
}

namespace {

json reason(const ReviewDecision& d, const MoveReview& r) {
  const int seat = d.seat;
  const Game& g = d.game;
  const Action& best = r.best;
  const Action& played = r.played;

  if (r.best_now >= 0.5 && r.played_now <= r.best_now - 0.25) {
    return {{"kind", "wins_now"}, {"best_now", r.best_now}, {"played_now", r.played_now}};
  }
  if (best.kind == ActionKind::kDiscard) {
    const auto kept = [&](const Action& a) {
      Cards hand = g.players[at(seat)].resources;
      for (std::size_t c = 0; c < hand.size(); ++c) hand[c] -= a.give[c];
      return pays_for(hand);
    };
    const json keeps = without(kept(best), kept(played));
    if (keeps.empty()) return {{"kind", "later"}};
    return {{"kind", "discard"}, {"keeps", keeps}};
  }
  if (best.kind == ActionKind::kRespondTrade) {
    Cards hand = g.players[at(seat)].resources;
    const json before = pays_for(hand);
    for (std::size_t c = 0; c < hand.size(); ++c) hand[c] += g.offer.give[c] - g.offer.get[c];
    return {{"kind", "trade"},
            {"accepted", played.accept},
            {"proposer", g.offer.proposer},
            {"points", g.visible_points(g.offer.proposer)},
            {"builds", without(pays_for(hand), before)},
            {"breaks", without(before, pays_for(hand))}};
  }
  if (best.kind == ActionKind::kMoveRobber && played.kind == ActionKind::kMoveRobber) {
    const auto b = blocked(g, best.target);
    const auto p = blocked(g, played.target);
    return {{"kind", "robber"},
            {"best_hex", best.target},
            {"played_hex", played.target},
            {"best_blocks", std::vector<int>(b.begin(), b.begin() + g.player_count)},
            {"played_blocks", std::vector<int>(p.begin(), p.begin() + g.player_count)},
            {"leader", leader_of(g, seat)}};
  }
  if (best.kind == ActionKind::kSteal && played.kind == ActionKind::kSteal) {
    json points = json::array();
    json cards = json::array();
    for (int s = 0; s < g.player_count; ++s) {
      points.push_back(g.visible_points(s));
      cards.push_back(g.players[at(s)].card_count());
    }
    return {{"kind", "victim"},
            {"best_victim", best.target},
            {"played_victim", played.target},
            {"points", points},
            {"cards", cards}};
  }
  const Game gb = after(g, seat, best);
  const Game gp = after(g, seat, played);
  if (gb.longest_road == seat && gp.longest_road != seat && g.longest_road != seat) return {{"kind", "longest_road"}};
  if (gb.largest_army == seat && gp.largest_army != seat && g.largest_army != seat) return {{"kind", "largest_army"}};
  if (gb.visible_points(seat) > gp.visible_points(seat)) {
    return {{"kind", "points"}, {"best_points", gb.visible_points(seat)}, {"played_points", gp.visible_points(seat)}};
  }
  const auto building = [](const Action& a) {
    return a.kind == ActionKind::kBuildSettlement || a.kind == ActionKind::kUpgradeCity;
  };
  if (building(best)) {
    json numbers = json::array();
    const int pips_best = node_pips(g, best.target, &numbers);
    const int pips_played = building(played) ? node_pips(g, played.target) : 0;
    if (pips_best > pips_played) {
      return {{"kind", "production"},
              {"node", best.target},
              {"city", best.kind == ActionKind::kUpgradeCity},
              {"pips", pips_best},
              {"numbers", numbers},
              {"played_pips", pips_played}};
    }
  }
  // A settlement on a port the player has none of, where the move played gets none.
  if (best.kind == ActionKind::kBuildSettlement) {
    const int port = port_at(g, best.target);
    const int played_port = played.kind == ActionKind::kBuildSettlement ? port_at(g, played.target) : -1;
    if (port >= 0 && port != played_port && !has_port(g, seat, port)) {
      return {{"kind", "port"},
              {"node", best.target},
              {"port", port == 0 ? std::string("3:1") : std::string(resource_name(static_cast<Resource>(port - 1)))}};
    }
  }
  // A trade or a card that pays for something the move played does not.
  const json gained = without(affordable(gb, seat), affordable(gp, seat));
  const bool card_or_trade = best.kind == ActionKind::kTradeWithBank || best.kind == ActionKind::kConfirmTrade ||
                             best.kind == ActionKind::kPlayYearOfPlenty || best.kind == ActionKind::kPlayMonopoly;
  if (card_or_trade && !gained.empty()) return {{"kind", "enables"}, {"builds", gained}};
  if (best.kind == ActionKind::kBuildRoad) {
    // A road that reaches a corner to settle on, the best such corner.
    const NodeMask fresh = settle_spots(gb, seat) & ~settle_spots(gp, seat) & ~settle_spots(g, seat);
    int spot = -1;
    for_each_node(fresh, [&](int n) {
      if (spot < 0 || node_pips(g, n) > node_pips(g, spot)) spot = n;
    });
    if (spot >= 0) {
      json numbers = json::array();
      const int p = node_pips(g, spot, &numbers);
      return {{"kind", "road_spot"}, {"node", spot}, {"pips", p}, {"numbers", numbers}};
    }
    const int lb = gb.road_lengths[at(seat)];
    const int lp = gp.road_lengths[at(seat)];
    if (lb > lp) {
      const int holder = g.longest_road;
      return {{"kind", "road_length"},
              {"best_length", lb},
              {"played_length", lp},
              {"holder", holder},
              {"holder_length", holder >= 0 ? g.road_lengths[at(holder)] : 0}};
    }
  }
  if (played.kind == ActionKind::kEndTurn && builds(best.kind)) return {{"kind", "ended_turn"}};
  if (best.kind == ActionKind::kBuyDevCard) {
    // The deck as the player saw it: every card not played and not in hand.
    const auto played_cards = played_dev_cards(g);
    const Player& me = g.players[at(seat)];
    std::array<int, kDevCardKinds> unseen{};
    int left = 0;
    for (std::size_t c = 0; c < unseen.size(); ++c) {
      unseen[c] = kDevDeckComposition[c] - played_cards[c] - me.dev_cards[c] - me.new_dev_cards[c];
      left += unseen[c];
    }
    const int holder = g.largest_army;
    return {{"kind", "dev_card"},
            {"unseen", left},
            {"points", unseen[static_cast<std::size_t>(DevCard::kVictoryPoint)]},
            {"knights", unseen[static_cast<std::size_t>(DevCard::kKnight)]},
            {"my_knights", me.knights},
            {"holder", holder},
            {"holder_knights", holder >= 0 ? g.players[at(holder)].knights : 0}};
  }
  return {{"kind", "later"}};
}

}  // namespace

json explain(const ReviewDecision& d, const MoveReview& r) {
  if (r.grade < Grade::kInaccuracy) return nullptr;
  json why = reason(d, r);
  if (why["kind"] != "wins_now") add_measured(why, r, d.game.player_count);
  return why;
}

json review_json(const MoveReview& r) {
  return {{"state", r.state},
          {"seat", r.seat},
          {"turn", r.turn},
          {"played", action_json(r.played)},
          {"best", action_json(r.best)},
          {"played_value", r.played_value},
          {"best_value", r.best_value},
          {"loss", r.loss},
          {"error", r.error},
          {"error_unpaired", r.error_unpaired},
          {"grade", grade_name(r.grade)},
          {"within_noise", r.within_noise},
          {"best_now", r.best_now},
          {"played_now", r.played_now},
          {"candidates", r.candidates},
          {"playouts", r.playouts},
          {"confirmed", r.confirmed},
          {"leads_on", r.leads_on},
          {"settled", r.settled}};
}

ReviewSummary summarize(std::span<const MoveReview> reviews) {
  ReviewSummary s;
  double total = 0;
  for (const MoveReview& r : reviews) {
    ++s.decisions;
    ++s.grades[static_cast<std::size_t>(r.grade)];
    total += std::max(r.loss, 0.0);
  }
  if (s.decisions > 0) s.mean_loss = total / s.decisions;
  return s;
}

}  // namespace cae
