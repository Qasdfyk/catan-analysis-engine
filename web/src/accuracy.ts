// Accuracy on the page: the page's copy of include/catan/accuracy.hpp
// (lichess's accuracy over our move review, with the loss relative to the
// chance the player had). The reviews arrive one by one
// from the workers, so the page folds them itself instead of asking the
// engine; accuracy.test.ts checks this copy against the same cases as the
// C++ (tests/accuracy-cases.json).

import type { GradeRun, MoveReview } from './grades';

/** The chance of a seat of four at the start, and the least chance a loss is relative to. */
export const BASELINE = 0.25;
export const FLOOR = 0.02;

/** The loss relative to the chance the player had (accuracy.hpp). */
export const relativeLoss = (loss: number, chance: number): number => (BASELINE * loss) / Math.max(chance, FLOOR);

/** The accuracy of one move from its (relative) loss in chance to win (0.05 = 5 pp). */
export function moveAccuracy(loss: number): number {
  const pp = 100 * loss;
  if (pp <= 0) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * pp) - 3.166924740191411;
  return Math.min(100, Math.max(0, raw + 1));
}

export interface GameAccuracy {
  /** (weighted + harmonic) / 2, what the page shows. */
  accuracy: number;
  weighted: number;
  harmonic: number;
  decisions: number;
}

/** Population standard deviation, as lichess's. */
function deviation(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
}

/** One player's accuracy over a game, from their decisions in the order of the game. */
export function gameAccuracy(reviews: Pick<MoveReview, 'best_value' | 'played_value' | 'loss'>[]): GameAccuracy | null {
  const n = reviews.length;
  if (n === 0) return null;
  // The player's chance to win in pp: before each decision, after the last.
  const chance = [...reviews.map((r) => 100 * r.best_value), 100 * reviews[n - 1].played_value];
  // One window per move: the first (size - 2) moves reuse the first window, then it slides.
  const size = Math.min(8, Math.max(2, Math.floor(n / 10)));
  const weights: number[] = [];
  for (let i = 0; i + 2 < size; i++) weights.push(deviation(chance.slice(0, size)));
  for (let start = 0; start + size <= chance.length; start++) weights.push(deviation(chance.slice(start, start + size)));
  const w = weights.map((x) => Math.min(12, Math.max(0.5, x)));

  let weightedSum = 0;
  let weightTotal = 0;
  let inverseSum = 0;
  reviews.forEach((r, i) => {
    const a = moveAccuracy(relativeLoss(r.loss, r.best_value));
    weightedSum += a * w[i];
    weightTotal += w[i];
    inverseSum += 1 / Math.max(1, a);
  });
  const weighted = weightedSum / weightTotal;
  const harmonic = n / inverseSum;
  return { accuracy: (weighted + harmonic) / 2, weighted, harmonic, decisions: n };
}

/** The accuracy of a review run, over the decisions graded so far, in the order of the game. */
export function runAccuracy(run: GradeRun | null): GameAccuracy | null {
  return gameAccuracy((run?.reviews ?? []).filter((r): r is MoveReview => !!r));
}
