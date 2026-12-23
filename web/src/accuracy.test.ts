// The page's accuracy against the cases the C++ is tested on
// (tests/accuracy-cases.json, from an independent Python port of
// lichess's code), so the two copies cannot drift apart.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gameAccuracy, moveAccuracy, relativeLoss } from './accuracy';

interface Case {
  name: string;
  reviews: { best_value: number; played_value: number; loss: number }[];
  accuracy: number;
  decisions: number;
  weighted: number;
  harmonic: number;
}

const { cases } = JSON.parse(readFileSync(new URL('../../tests/accuracy-cases.json', import.meta.url), 'utf8')) as {
  cases: Case[];
};

describe('accuracy', () => {
  it('follows lichess’s curve for one move', () => {
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(-0.02)).toBe(100);
    expect(moveAccuracy(0.05)).toBeCloseTo(80.8, 1);
    expect(moveAccuracy(0.1)).toBeCloseTo(64.6, 1);
    expect(moveAccuracy(0.9)).toBe(0);
  });

  it('takes the loss relative to the chance the player had', () => {
    expect(relativeLoss(0.3, 0.6)).toBeCloseTo(0.125, 12);
    expect(relativeLoss(0.03, 0.06)).toBeCloseTo(0.125, 12);
    expect(relativeLoss(0.004, 0.001)).toBeCloseTo(0.05, 12);
  });

  it('is null without decisions', () => {
    expect(gameAccuracy([])).toBeNull();
  });

  it.each(cases.map((c) => [c.name, c] as const))('matches the lichess port: %s', (_, c) => {
    const g = gameAccuracy(c.reviews);
    expect(g).not.toBeNull();
    expect(g!.decisions).toBe(c.decisions);
    expect(g!.accuracy).toBeCloseTo(c.accuracy, 9);
    expect(g!.weighted).toBeCloseTo(c.weighted, 9);
    expect(g!.harmonic).toBeCloseTo(c.harmonic, 9);
  });
});
