// The words and picks on top of the review.

import { describe, expect, it } from 'vitest';
import { settled, type GradeRun, type MoveReview } from './grades';
import { loadEngine } from './engine';
import type { SetupRun } from './setup';
import { balanceText, costliest, gradeOfLoss, resultText, tally, turningPoint } from './summary';
import type { ChanceRun } from './chances';
import type { GameRecord } from './types';

const players = [
  { seat: 0, name: 'You', color: 'red', kind: 'human', bot_level: null },
  { seat: 1, name: 'Ada', color: 'blue', kind: 'bot', bot_level: 'hard' },
];

const move = (state: number, best: number, played: number, over: Partial<MoveReview> = {}): MoveReview => ({
  state,
  seat: 0,
  turn: 9,
  played: { kind: 'end_turn' },
  best: { kind: 'buy_dev_card' },
  played_value: played,
  best_value: best,
  loss: best - played,
  error: 0.01,
  grade: gradeOfLoss(best - played),
  within_noise: false,
  best_now: 0,
  played_now: 0,
  candidates: 4,
  playouts: 2000,
  confirmed: 800,
  leads_on: false,
  settled: false,
  why: null,
  ...over,
});

describe('costliest', () => {
  it('takes the biggest losses first and leaves the good moves out', () => {
    const reviews = [move(10, 0.3, 0.26), move(20, 0.5, 0.3), move(30, 0.4, 0.39), move(40, 0.5, 0.42)];
    const run: GradeRun = { seat: 0, decisions: [], reviews, workers: 0, seconds: 0, error: '' };
    expect(costliest(run, null as SetupRun | null, 0).map((c) => [c.pos, c.grade])).toEqual([
      [21, 'blunder'],
      [41, 'mistake'],
      [11, 'inaccuracy'],
    ]);
    expect(tally(run, null, 0)).toEqual({ counts: { good: 1, inaccuracy: 1, mistake: 1, blunder: 1 }, total: 4 });
  });
});

describe('the story', () => {
  const record = (winner: number, points: number[]) => ({ players, result: { winner_seat: winner, victory_points: points } }) as unknown as GameRecord;

  it('says how the game ended', () => {
    expect(resultText(record(0, [10, 7]), 0)).toBe('You won 10 to 7');
    expect(resultText(record(1, [9, 10]), 0)).toBe('Ada won with 10 points, you had 9');
    expect(resultText(record(1, [9, 10]), 1)).toBe('Ada won 10 to 9');
  });

  it('claims nothing the error does not allow', () => {
    expect(balanceText({ dice: -0.1, decisions: 0.02, error: 0.2 })).toMatch(/^The dice were about even, and so/);
    expect(balanceText({ dice: -0.3, decisions: 0.02, error: 0.03 })).toMatch(/^The dice cost 30 points/);
    expect(balanceText({ dice: 0.3, decisions: -0.2, error: 0.03 })).toBe('The dice added 30 points of winning chance, the moves at the table cost 20.');
  });

  it('has no turning point before there is a curve', () => {
    expect(turningPoint(null as ChanceRun | null, 4, 0)).toBeNull();
  });
});

describe('settled', () => {
  it('holds a grade back until the next decision of the turn is graded, then lifts it', async () => {
    const { settleReviews } = await loadEngine();
    const first = move(10, 0.57, 0.44, { leads_on: true, grade: 'blunder' });
    expect(settled([first], settleReviews)[0]).toBeUndefined();
    const out = settled([first, move(11, 0.57, 0.57)], settleReviews);
    expect(out[0]?.settled).toBe(true);
    expect(out[0]?.grade).toBe('good');
    expect(out[0]?.loss).toBeCloseTo(0);
    // One missing in between: the others still show.
    expect(settled([undefined, first, move(11, 0.57, 0.57), undefined], settleReviews).slice(1).every(Boolean)).toBe(true);
  });
});
