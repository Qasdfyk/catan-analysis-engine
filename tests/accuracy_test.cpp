// Accuracy: lichess's curve for one move, the loss relative to the chance,
// and the game accuracy against cases worked out by an independent Python
// port of lichess's code (tests/accuracy_cases.py)
// (tests/accuracy-cases.json; web/src/accuracy.test.ts checks the
// page's copy against the same cases).

#include "catan/accuracy.hpp"

#include <gtest/gtest.h>

#include <nlohmann/json.hpp>

#include <fstream>
#include <vector>

namespace cae {
namespace {

using json = nlohmann::json;

TEST(Accuracy, MoveCurve) {
  EXPECT_DOUBLE_EQ(move_accuracy(0), 100);
  EXPECT_DOUBLE_EQ(move_accuracy(-0.02), 100);  // noise below zero: as good as the best
  // The curve with lichess's bonus of 1 (the values in accuracy.hpp).
  EXPECT_NEAR(move_accuracy(0.05), 80.8, 0.05);
  EXPECT_NEAR(move_accuracy(0.10), 64.6, 0.05);
  EXPECT_NEAR(move_accuracy(0.40), 15.9, 0.05);
  EXPECT_NEAR(move_accuracy(0.80), 1.0, 0.05);
  EXPECT_DOUBLE_EQ(move_accuracy(0.90), 0);
  // Falls as the loss grows, until it reaches 0 (at about 84 pp).
  for (double loss = 0.001; loss < 0.8; loss += 0.01) EXPECT_GT(move_accuracy(loss), move_accuracy(loss + 0.01));
}

TEST(Accuracy, LossRelativeToTheChance) {
  // Half of one's chance costs the same at 60% and at 6%: 12.5 pp.
  EXPECT_DOUBLE_EQ(relative_loss(0.30, 0.60), 0.125);
  EXPECT_DOUBLE_EQ(relative_loss(0.03, 0.06), 0.125);
  // At the start of a game of four the loss is what it is.
  EXPECT_DOUBLE_EQ(relative_loss(0.05, 0.25), 0.05);
  // Below the floor the chance counts as 2%.
  EXPECT_DOUBLE_EQ(relative_loss(0.004, 0.001), 0.05);
}

TEST(Accuracy, NoDecisions) { EXPECT_FALSE(game_accuracy({}).has_value()); }

TEST(Accuracy, AHopelessGameDoesNotBuryTheMistakeThatLostIt) {
  MoveReview setup;
  setup.best_value = 0.28;
  setup.played_value = 0.03;
  setup.loss = 0.25;
  std::vector<MoveReview> reviews{setup};
  const double alone = game_accuracy(reviews)->accuracy;
  reviews.resize(40);  // all at a chance of 0
  EXPECT_DOUBLE_EQ(game_accuracy(reviews)->accuracy, alone);
  EXPECT_FALSE(game_accuracy(std::span(reviews).subspan(1)).has_value());
}

TEST(Accuracy, MatchesLichessPort) {
  std::ifstream in(std::string(CATAN_TEST_DATA_DIR) + "/../accuracy-cases.json");
  const json cases = json::parse(in).at("cases");
  ASSERT_GE(cases.size(), 4U);
  for (const json& c : cases) {
    std::vector<MoveReview> reviews;
    for (const json& r : c.at("reviews")) {
      MoveReview m;
      m.best_value = r.at("best_value").get<double>();
      m.played_value = r.at("played_value").get<double>();
      m.loss = r.at("loss").get<double>();
      reviews.push_back(m);
    }
    const auto g = game_accuracy(reviews);
    ASSERT_TRUE(g.has_value());
    SCOPED_TRACE(c.at("name").get<std::string>());
    EXPECT_EQ(g->decisions, c.at("decisions").get<int>());
    EXPECT_NEAR(g->accuracy, c.at("accuracy").get<double>(), 1e-9);
    EXPECT_NEAR(g->weighted, c.at("weighted").get<double>(), 1e-9);
    EXPECT_NEAR(g->harmonic, c.at("harmonic").get<double>(), 1e-9);
  }
}

TEST(Accuracy, HarmonicMeanPunishesOneBlunder) {
  // 20 moves at 1 pp lost, then the same with one of them a 30 pp blunder:
  // the harmonic mean drops more than the plain mean would.
  std::vector<MoveReview> clean(20);
  for (MoveReview& r : clean) {
    r.best_value = 0.3;
    r.loss = 0.01;
    r.played_value = 0.29;
  }
  std::vector<MoveReview> blunder = clean;
  blunder[10].loss = 0.30;
  blunder[10].played_value = 0.0;
  const auto a = game_accuracy(clean);
  const auto b = game_accuracy(blunder);
  ASSERT_TRUE(a && b);
  const double plain_drop =
      (move_accuracy(relative_loss(0.01, 0.3)) - move_accuracy(relative_loss(0.30, 0.3))) / 20;
  EXPECT_GT(a->harmonic - b->harmonic, plain_drop);
}

}  // namespace
}  // namespace cae
