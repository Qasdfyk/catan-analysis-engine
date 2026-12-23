// The move review: which decisions it grades and with what knowledge, the
// grade of a loss, a winning move skipped, and a review
// that does not change when only cards the player could not see change.

#include "catan/belief.hpp"
#include "catan/expert.hpp"
#include "catan/record.hpp"
#include "catan/review.hpp"
#include "catan/topology.hpp"

#include <gtest/gtest.h>

#include <bit>
#include <cmath>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

namespace cae {
namespace {

using json = nlohmann::json;

constexpr std::size_t at(int i) noexcept { return static_cast<std::size_t>(i); }

json read_record(const std::string& name) {
  std::ifstream in(std::string(CATAN_TEST_DATA_DIR) + "/" + name);
  std::stringstream text;
  text << in.rdbuf();
  return json::parse(text.str());
}

ReviewConfig small() {
  ReviewConfig c;
  c.label.first_playouts = 8;
  c.label.finalists = 2;
  c.label.confirm_playouts = 64;
  return c;
}

TEST(Review, DecisionsAreThePlayersOwnWithWhatTheyKnewThen) {
  const json record = read_record("hard-game-00030.json");
  const std::vector<ReviewDecision> all = review_decisions(record, 2);
  ASSERT_GE(all.size(), 10U);
  int last = -1;
  for (const ReviewDecision& d : all) {
    EXPECT_EQ(d.seat, 2);
    EXPECT_GT(d.state, last);
    last = d.state;
    EXPECT_NE(d.game.phase, Phase::kSetup);
    const json& event = record["events"][at(d.state)];
    EXPECT_EQ(event["seat"], 2);
    EXPECT_EQ(action_from_event(event), d.played);
  }
  // The same as replaying the record up to each decision from scratch.
  for (const std::size_t i : {std::size_t{0}, all.size() / 2, all.size() - 1}) {
    const ReviewDecision& d = all[i];
    json cut = record;
    cut["events"] = json(std::vector<json>(record["events"].begin(), record["events"].begin() + d.state));
    const TablePosition table = table_from_record(cut);
    EXPECT_EQ(snapshot(table.game), snapshot(d.game));
    EXPECT_EQ(table.belief.known[2], d.known);
    EXPECT_EQ(memory_json(table.memory), memory_json(d.memory));
  }
  EXPECT_GT(review_decisions(record, 2, true).size(), all.size());  // the setup on top
}

TEST(Review, GradesFollowTheThresholdsAndTheNoise) {
  const GradeThresholds t;  // 3, 6 and 12 pp, z = 1.96
  EXPECT_EQ(grade_of(0.50, 0.01, true, t), Grade::kBest);
  EXPECT_EQ(grade_of(0.02, 0.001, false, t), Grade::kGood);
  EXPECT_EQ(grade_of(0.04, 0.001, false, t), Grade::kInaccuracy);
  EXPECT_EQ(grade_of(0.04, 0.025, false, t), Grade::kGood);  // within 1.96 errors of zero
  EXPECT_EQ(grade_of(0.07, 0.01, false, t), Grade::kMistake);
  EXPECT_EQ(grade_of(0.12, 0.01, false, t), Grade::kBlunder);
  EXPECT_EQ(grade_of(-0.05, 0.01, false, t), Grade::kGood);
}

// The last move of the winner ends the game. Ending the turn instead puts
// off a certain win: not the best move. (Not a blunder: with the cards in
// hand the player mostly wins a round later, so the loss is only a few pp.)
TEST(Review, SkippingTheWinningMoveIsNotBest) {
  const json record = read_record("hard-game-00030.json");
  const int winner = record["result"]["winner_seat"].get<int>();
  const std::vector<ReviewDecision> all = review_decisions(record, winner);
  ASSERT_FALSE(all.empty());
  ReviewDecision d = all.back();
  Game after = d.game;
  Rng rng(1);
  ASSERT_EQ(apply_action(after, d.seat, d.played, rng), Error::kNone);
  ASSERT_TRUE(after.game_over);

  const MoveReview right = review_decision(d, small(), {});
  EXPECT_EQ(right.grade, Grade::kBest);
  EXPECT_DOUBLE_EQ(right.played_value, 1.0);

  d.played = Action{};
  d.played.kind = ActionKind::kEndTurn;
  const MoveReview wrong = review_decision(d, small(), {});
  EXPECT_NE(wrong.grade, Grade::kBest);
  EXPECT_DOUBLE_EQ(wrong.best_value, 1.0);
  EXPECT_LT(wrong.played_value, 1.0);
  EXPECT_NEAR(wrong.loss, 1.0 - wrong.played_value, 1e-12);
  // Against a sure win there is nothing to pair: both errors are the spread
  // of the played move alone (up to n - 1 against n).
  EXPECT_GT(wrong.error, 0.0);
  EXPECT_NEAR(wrong.error, wrong.error_unpaired, 0.001);
}

// Replace every card the player could not see by another draw that agrees
// with what they knew: the review must not move at all.
TEST(Review, CardsThePlayerCouldNotSeeDoNotChangeTheReview) {
  const json record = read_record("zoo-game-00088.json");
  const std::vector<ReviewDecision> all = review_decisions(record, 1);
  ASSERT_GT(all.size(), 10U);
  for (const std::size_t i : {all.size() / 3, 2 * all.size() / 3}) {
    const ReviewDecision& d = all[i];
    ReviewDecision other = d;
    Rng rng(99);
    other.game = determinize(d.game, d.seat, d.known, rng);
    const MoveReview a = review_decision(d, small(), {});
    const MoveReview b = review_decision(other, small(), {});
    EXPECT_EQ(a.best, b.best);
    EXPECT_DOUBLE_EQ(a.played_value, b.played_value);
    EXPECT_DOUBLE_EQ(a.best_value, b.best_value);
    EXPECT_EQ(a.grade, b.grade);
  }
}

// "Why": facts only for an inaccuracy or worse, and the first kind that applies.
TEST(Review, WhyNamesAWinOnTheSpot) {
  const json record = read_record("hard-game-00030.json");
  const int winner = record["result"]["winner_seat"].get<int>();
  ReviewDecision d = review_decisions(record, winner).back();
  d.played = Action{};
  d.played.kind = ActionKind::kEndTurn;
  MoveReview r = review_decision(d, small(), {});
  EXPECT_DOUBLE_EQ(r.best_now, 1.0);   // the best move ends the game
  EXPECT_DOUBLE_EQ(r.played_now, 0.0);  // ending the turn cannot win in it
  r.grade = Grade::kGood;
  EXPECT_TRUE(explain(d, r).is_null());
  r.grade = Grade::kMistake;
  EXPECT_EQ(explain(d, r)["kind"], "wins_now");
}

TEST(Review, WhyCountsThePipsTheRobberBlocks) {
  const json record = read_record("hard-game-00030.json");
  for (const ReviewDecision& d : review_decisions(record)) {
    if (d.played.kind != ActionKind::kMoveRobber) continue;
    const Game& g = d.game;
    // The desert blocks nothing; any hex with a building blocks its pips
    // once per settlement and twice per city.
    int desert = -1;
    for (int h = 0; h < kHexCount; ++h) {
      if (g.board.number[at(h)] == 0) desert = h;
    }
    MoveReview r;
    r.seat = d.seat;
    r.played = d.played;
    r.best = d.played;
    r.best.target = desert;
    r.grade = Grade::kBlunder;
    const json why = explain(d, r);
    ASSERT_EQ(why["kind"], "robber");
    for (const json& n : why["best_blocks"]) EXPECT_EQ(n, 0);
    const int hex = d.played.target;
    const int number = g.board.number[at(hex)];
    const int pips = 6 - std::abs(7 - number);
    for (int s = 0; s < g.player_count; ++s) {
      const Player& p = g.players[at(s)];
      const NodeMask corners = kTopology.hex_node_mask[at(hex)];
      const int expected = pips * (std::popcount(p.settlements & corners) + 2 * std::popcount(p.cities & corners));
      EXPECT_EQ(why["played_blocks"][at(s)], expected);
    }
    EXPECT_NE(why["leader"], d.seat);
    return;
  }
  FAIL() << "no robber move in the game";
}

TEST(Review, WhyNamesThePointsOfABuilding) {
  const json record = read_record("hard-game-00030.json");
  for (const ReviewDecision& d : review_decisions(record)) {
    if (d.played.kind != ActionKind::kUpgradeCity) continue;
    MoveReview r;
    r.seat = d.seat;
    r.best = d.played;  // the city as the best move, ending the turn as the one played
    r.played = Action{};
    r.played.kind = ActionKind::kEndTurn;
    r.grade = Grade::kInaccuracy;
    const json why = explain(d, r);
    // A city scores a point unless the turn's points were the Longest Road's.
    if (why["kind"] == "longest_road" || why["kind"] == "largest_army") continue;
    ASSERT_EQ(why["kind"], "points");
    EXPECT_EQ(why["best_points"].get<int>(), why["played_points"].get<int>() + 1);
    return;
  }
  FAIL() << "no city in the game";
}

// Two moves of one turn, then one of another turn.
std::vector<MoveReview> turn_of_two(double best, double played, double next_best) {
  std::vector<MoveReview> r(3);
  for (MoveReview& m : r) m.confirmed = 800;
  r[0].best_value = best;
  r[0].played_value = played;
  r[0].loss = best - played;
  r[0].error = 0.01;
  r[0].grade = grade_of(r[0].loss, r[0].error, false, {});
  r[0].leads_on = true;
  r[1].best_value = r[1].played_value = next_best;
  r[2].best_value = r[2].played_value = 0.99;
  return r;
}

TEST(Review, AMoveIsWorthTheBestThePlayerCouldStillDo) {
  // The playouts did not see what the player went on to do: nothing lost.
  std::vector<MoveReview> r = turn_of_two(0.57, 0.44, 0.57);
  ASSERT_EQ(r[0].grade, Grade::kBlunder);
  settle_turns(r);
  EXPECT_TRUE(r[0].settled);
  EXPECT_DOUBLE_EQ(r[0].played_value, 0.57);
  EXPECT_DOUBLE_EQ(r[0].loss, 0.0);
  EXPECT_EQ(r[0].grade, Grade::kGood);
  // The next turn's 0.99 reaches nothing: a roll lies in between.
  EXPECT_FALSE(r[1].settled);

  // The move did cost something, only less than the playouts said.
  r = turn_of_two(0.57, 0.30, 0.48);
  settle_turns(r);
  EXPECT_NEAR(r[0].loss, 0.09, 1e-12);
  EXPECT_EQ(r[0].grade, Grade::kMistake);

  // What follows is worse than the playouts' own way on: nothing changes.
  r = turn_of_two(0.57, 0.44, 0.40);
  settle_turns(r);
  EXPECT_FALSE(r[0].settled);
  EXPECT_DOUBLE_EQ(r[0].loss, 0.57 - 0.44);
}

TEST(Review, SettlingAsJsonIsTheSame) {
  std::vector<MoveReview> r = turn_of_two(0.57, 0.30, 0.48);
  json list = json::array();
  for (const MoveReview& m : r) list.push_back(review_json(m));
  settle_turns(r);
  settle_turns_json(list);
  for (std::size_t i = 0; i < r.size(); ++i) {
    json expected = review_json(r[i]);
    list[i].erase("why");
    EXPECT_EQ(list[i], expected) << i;
  }
}

TEST(Review, DecisionsOfATurnLeadOnUntilChanceComesIn) {
  const json record = read_record("hard-game-00030.json");
  int linked = 0;
  for (int seat = 0; seat < 4; ++seat) {
    const std::vector<ReviewDecision> all = review_decisions(record, seat);
    for (std::size_t i = 0; i < all.size(); ++i) {
      if (!all[i].leads_on) continue;
      ++linked;
      ASSERT_LT(i + 1, all.size());
      EXPECT_EQ(all[i].game.turn_number, all[i + 1].game.turn_number);
      for (int e = all[i].state; e < all[i + 1].state; ++e) {
        const std::string action = record["events"][at(e)]["action"];
        EXPECT_TRUE(action != "roll_dice" && action != "steal" && action != "buy_dev_card" && action != "play_monopoly")
            << action;
      }
    }
  }
  EXPECT_GT(linked, 20);
}

TEST(Review, GradesDiscardsAndAnswersTheRulesAllow) {
  int discards = 0;
  int answers = 0;
  for (const char* name : {"hard-game-00030.json", "zoo-game-00088.json", "zoo-game-00206.json"}) {
    for (const ReviewDecision& d : review_decisions(read_record(name))) {
      const bool discard = d.played.kind == ActionKind::kDiscard;
      if (!discard && d.played.kind != ActionKind::kRespondTrade) continue;
      ++(discard ? discards : answers);
      const std::vector<Action> moves = answer_candidates(d.game, d.seat);
      EXPECT_GE(moves.size(), 2U);
      EXPECT_LE(moves.size(), at(kDiscardsConsidered));
      Rng rng(5);
      const Game seen = determinize(d.game, d.seat, d.known, rng);
      for (const Action& a : moves) {
        Game after = seen;
        EXPECT_EQ(apply_action(after, d.seat, a, rng), Error::kNone) << name << " state " << d.state;
      }
      if (!discard) {
        // The player who asked holds the cards on offer in every drawn hand.
        const Cards& hand = seen.players[at(d.game.offer.proposer)].resources;
        for (std::size_t r = 0; r < hand.size(); ++r) EXPECT_GE(hand[r], d.game.offer.give[r]);
      }
      if (discards + answers <= 3) {
        const MoveReview r = review_decision(d, small(), {});
        EXPECT_GE(r.candidates, 2);
        EXPECT_GE(r.best_value, 0.0);
      }
    }
  }
  EXPECT_GT(discards, 0);
  EXPECT_GT(answers, 0);
}

TEST(Review, WhySaysWhatThePlayoutsMeasured) {
  const json record = read_record("hard-game-00030.json");
  ReviewDecision d = review_decisions(record, 0).front();
  MoveReview r;
  r.seat = 0;
  r.played = d.played;
  r.best = d.played;  // nothing on the board tells the moves apart
  r.grade = Grade::kMistake;
  EXPECT_FALSE(explain(d, r).contains("shift"));
  r.best_ends = {2, 4, 1.0, 0.2, 0.5};
  r.played_ends = {2, 4, 0.4, 0.2, 0.5};
  r.best_wins = {0.4, 0.2, 0.2, 0.2};
  r.played_wins = {0.3, 0.2, 0.29, 0.21};
  const json why = explain(d, r);
  EXPECT_EQ(why["shift"]["source"], "longest_road");
  EXPECT_DOUBLE_EQ(why["shift"]["best"].get<double>(), 0.5);  // the share of playouts, not points
  EXPECT_DOUBLE_EQ(why["shift"]["played"].get<double>(), 0.2);
  EXPECT_EQ(why["rival"]["seat"], 2);
}

TEST(Review, AReviewIsReproducibleAndSummed) {
  const json record = read_record("zoo-game-00206.json");
  std::vector<ReviewDecision> all = review_decisions(record, 0);
  all.resize(std::min<std::size_t>(all.size(), 6));
  std::vector<MoveReview> reviews;
  for (const ReviewDecision& d : all) {
    const MoveReview a = review_decision(d, small(), {});
    const MoveReview b = review_decision(d, small(), {});
    EXPECT_EQ(review_json(a), review_json(b));
    reviews.push_back(a);
  }
  const ReviewSummary s = summarize(reviews);
  EXPECT_EQ(s.decisions, static_cast<int>(reviews.size()));
  int graded = 0;
  for (const int g : s.grades) graded += g;
  EXPECT_EQ(graded, s.decisions);
  EXPECT_GE(s.mean_loss, 0.0);
}

}  // namespace
}  // namespace cae
