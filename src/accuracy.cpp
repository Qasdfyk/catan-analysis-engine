#include "catan/accuracy.hpp"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace cae {

double move_accuracy(double loss) noexcept {
  const double pp = 100 * loss;
  if (pp <= 0) return 100;
  const double raw = 103.1668100711649 * std::exp(-0.04354415386753951 * pp) - 3.166924740191411;
  return std::clamp(raw + 1, 0.0, 100.0);
}

double relative_loss(double loss, double chance) noexcept {
  return kAccuracyBaseline * loss / std::max(chance, kAccuracyFloor);
}

namespace {

// Population standard deviation, as lichess's Maths.standardDeviation.
double deviation(std::span<const double> xs) {
  double mean = 0;
  for (const double x : xs) mean += x;
  mean /= static_cast<double>(xs.size());
  double sum = 0;
  for (const double x : xs) sum += (x - mean) * (x - mean);
  return std::sqrt(sum / static_cast<double>(xs.size()));
}

}  // namespace

std::optional<GameAccuracy> game_accuracy(std::span<const MoveReview> all_reviews) {
  // Out of the game: nothing left to lose, so nothing to be accurate about.
  std::vector<MoveReview> reviews;
  for (const MoveReview& r : all_reviews) {
    if (r.best_value >= kAccuracyFloor) reviews.push_back(r);
  }
  const std::size_t n = reviews.size();
  if (n == 0) return std::nullopt;

  // The player's chance to win in pp: before each decision, after the last.
  std::vector<double> chance;
  chance.reserve(n + 1);
  for (const MoveReview& r : reviews) chance.push_back(100 * r.best_value);
  chance.push_back(100 * reviews.back().played_value);

  // One window per move: the first (size - 2) moves reuse the first window,
  // then the window slides one point at a time (lichess's windows).
  const std::size_t size = std::clamp<std::size_t>(n / 10, 2, 8);
  std::vector<double> weights;
  weights.reserve(n);
  const std::span<const double> all(chance);
  for (std::size_t i = 0; i + 2 < size; ++i) weights.push_back(deviation(all.first(size)));
  for (std::size_t start = 0; start + size <= chance.size(); ++start) {
    weights.push_back(deviation(all.subspan(start, size)));
  }
  for (double& w : weights) w = std::clamp(w, 0.5, 12.0);

  double weighted_sum = 0;
  double weight_total = 0;
  double inverse_sum = 0;
  for (std::size_t i = 0; i < n; ++i) {
    const double a = move_accuracy(relative_loss(reviews[i].loss, reviews[i].best_value));
    weighted_sum += a * weights[i];
    weight_total += weights[i];
    inverse_sum += 1 / std::max(1.0, a);
  }
  GameAccuracy g;
  g.decisions = static_cast<int>(n);
  g.weighted = weighted_sum / weight_total;
  g.harmonic = static_cast<double>(n) / inverse_sum;
  g.accuracy = (g.weighted + g.harmonic) / 2;
  return g;
}

}  // namespace cae
