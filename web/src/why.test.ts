// The words of the move review: moves as phrases, and "why" from the
// engine's facts, on the example game's board.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './engine';
import { byEvent, countGrades, reviewAt, worstMoves, type GradeRun, type MoveReview } from './grades';
import type { BoardInfo, GameRecord, Topology } from './types';
import { actionText, cornerText, hexText, whyText, type Names } from './why';

const text = gunzipSync(readFileSync(new URL('../public/example.json.gz', import.meta.url))).toString('utf8');
let names: Names;

beforeAll(async () => {
  const engine = await loadEngine();
  const replay = new engine.Replay(text);
  names = {
    players: (JSON.parse(text) as GameRecord).players,
    board: JSON.parse(replay.boardJson()) as BoardInfo,
    topo: JSON.parse(engine.topologyJson()) as Topology,
  };
  replay.delete();
});

const review = (over: Partial<MoveReview>): MoveReview => ({
  state: 10,
  seat: 2,
  turn: 3,
  played: { kind: 'end_turn' },
  best: { kind: 'end_turn' },
  played_value: 0.2,
  best_value: 0.2,
  loss: 0,
  error: 0.01,
  grade: 'best',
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

describe('move phrases', () => {
  it('names a corner by its numbers and a hex by number and terrain', () => {
    const land = names.topo.nodes.findIndex((n) => n.hexes.length === 3 && n.hexes.every((h) => names.board.hexes[h].number > 0));
    const numbers = names.topo.nodes[land].hexes.map((h) => names.board.hexes[h].number);
    expect(cornerText(names, land)).toBe(numbers.join('·'));
    const desert = names.board.hexes.findIndex((h) => h.terrain === 'desert');
    expect(hexText(names, desert)).toBe('the desert');
    const other = desert === 0 ? 1 : 0;
    expect(hexText(names, other)).toBe(`the ${names.board.hexes[other].number} ${names.board.hexes[other].terrain}`);
  });

  it('says every kind of move', () => {
    expect(actionText({ kind: 'upgrade_city', target: 0 }, names)).toMatch(/^a city on /);
    expect(actionText({ kind: 'steal', target: 1 }, names)).toBe('stealing from Ada');
    expect(actionText({ kind: 'trade_with_bank', first: 'wood', second: 'ore' }, names)).toBe('trading wood for ore with the bank');
    expect(actionText({ kind: 'offer_trade', give: [1, 0, 0, 0, 0], get: [0, 0, 0, 0, 1] }, names)).toBe('offering 1 wood for 1 ore');
    expect(actionText({ kind: 'end_turn' }, names)).toBe('ending the turn');
    const road = { kind: 'build_road', target: 3 };
    expect(actionText(road, names)).toBe('a road');
    expect(actionText(road, names, { kind: 'build_road', target: 4 })).toBe('another road');
  });
});

describe('why', () => {
  it('is silent for best and good', () => {
    expect(whyText(review({ grade: 'good', why: null }), names)).toBeNull();
  });

  it('names a win on the spot', () => {
    const r = review({ grade: 'blunder', best: { kind: 'upgrade_city', target: 0 }, why: { kind: 'wins_now', best_now: 1, played_now: 0 } });
    expect(whyText(r, names)).toBe('It leads to a win this turn.');
    const maybe = { ...r, why: { kind: 'wins_now' as const, best_now: 0.6, played_now: 0.1 } };
    expect(whyText(maybe, names)).toBe('It leads to a win this turn 60% of the time; their move only 10%.');
  });

  it('says whose pips the robber takes, and never claims what the pips do not show', () => {
    const leader = review({
      grade: 'mistake',
      best: { kind: 'move_robber', target: 5 },
      why: { kind: 'robber', best_hex: 5, played_hex: 18, best_blocks: [0, 8, 0, 0], played_blocks: [0, 3, 0, 0], leader: 1 },
    });
    expect(whyText(leader, names)).toContain('It takes 8 pips from Ada, the leader; theirs took 3.');
    const worseByPips = review({
      grade: 'inaccuracy',
      best: { kind: 'move_robber', target: 5 },
      why: { kind: 'robber', best_hex: 5, played_hex: 18, best_blocks: [0, 0, 6, 3], played_blocks: [0, 10, 0, 10], leader: 1 },
    });
    expect(whyText(worseByPips, names)).toBeNull();
  });

  it('lists what a trade pays for', () => {
    const r = review({
      grade: 'mistake',
      best: { kind: 'trade_with_bank', first: 'brick', second: 'sheep' },
      why: { kind: 'enables', builds: ['city', 'development card'] },
    });
expect(whyText(r, names)).toBe('It gets Boole the cards for a city or a development card; their move does not.');
  });
});

describe('a reason nobody could use is left out', () => {
  const said = (why: MoveReview['why']) => whyText(review({ grade: 'mistake', why }), names);

  it('small differences between averages', () => {
    const shift = { source: 'settlements' as const, best: 0.9, played: 0.8 };
    expect(said({ kind: 'later', shift, rival: { seat: 1, best: 0.09, played: 0.12 } })).toBeNull();
    expect(said({ kind: 'later', shift, rival: { seat: 1, best: 0.09, played: 0.17 } })).toBe(
      'Their move helps Ada most: Ada wins 17% of the time instead of 9%.',
    );
  });

  it('one pip more, a poor corner, a victim with less to steal', () => {
    expect(said({ kind: 'production', node: 0, city: false, pips: 11, numbers: [5, 8, 11], played_pips: 10 })).toBeNull();
    expect(said({ kind: 'production', node: 0, city: false, pips: 12, numbers: [5, 6, 10], played_pips: 8 })).toBe(
      'It collects on 5, 6 and 10: 12 pips, against 8 for theirs.',
    );
    expect(said({ kind: 'road_spot', node: 0, pips: 1, numbers: [2] })).toBeNull();
    expect(said({ kind: 'victim', best_victim: 3, played_victim: 1, points: [2, 4, 3, 4], cards: [1, 5, 2, 2] })).toBeNull();
  });

  it('a longer road that is not one short of the award', () => {
    const road = { kind: 'road_length' as const, best_length: 4, played_length: 3, holder: -1, holder_length: 0 };
    expect(said(road)).toBe('It makes their road 4 long, one short of the Longest Road.');
    expect(said({ ...road, best_length: 3, played_length: 2 })).toBeNull();
    expect(said({ ...road, holder: 1, holder_length: 6 })).toBeNull();
    expect(said({ ...road, best_length: 6, holder: 1, holder_length: 6 })).toBe('It makes their road 6 long, one short of taking the Longest Road from Ada.');
  });

  it('says what a knight would do before it counts cards', () => {
    const deck = { kind: 'dev_card' as const, unseen: 20, points: 4, knights: 10, my_knights: 2, holder: -1, holder_knights: 0 };
    expect(said(deck)).toBe('One more knight takes the Largest Army, and 10 of the 20 cards Boole had not seen were knights.');
    expect(said({ ...deck, my_knights: 0 })).toBeNull();
    expect(said({ ...deck, my_knights: 0, unseen: 8, points: 5 })).toBe('5 of the 8 cards Boole had not seen were victory points.');
  });
});

describe('who the reasons speak to', () => {
  const why = {
    kind: 'later' as const,
    shift: { source: 'cities' as const, best: 1.5, played: 1.1 },
    rival: { seat: 0, best: 0.2, played: 0.3 },
  };
  const played = (seat: number): Names => ({ ...names, players: names.players.map((p) => (p.seat === seat ? { ...p, name: 'You' } : p)) });

  it('to the player, when it is their review', () => {
    expect(whyText(review({ why }), played(2))).toBe('After your move you finish with fewer cities: 1.1 on average instead of 1.5.');
    expect(whyText(review({ why: { kind: 'later', rival: why.rival } }), played(2))).toBe('Your move helps Grace most: Grace wins 30% of the time instead of 20%.');
  });

  it('about a bot by its name, and to the person as its opponent', () => {
    expect(whyText(review({ why }), played(0))).toBe('After their move Boole finishes with fewer cities: 1.1 on average instead of 1.5.');
    expect(whyText(review({ why: { kind: 'later', rival: why.rival } }), played(0))).toBe('Their move helps you most: you win 30% of the time instead of 20%.');
    expect(actionText({ kind: 'steal', target: 0 }, played(0))).toBe('stealing from you');
  });
});

describe('grades on the page', () => {
  const run: GradeRun = {
    seat: 2,
    decisions: [10, 20, 30].map((state) => ({ state, turn: 1, kind: 'x' })),
    reviews: [review({ state: 10 }), review({ state: 20, grade: 'blunder', loss: 0.3 }), review({ state: 30, grade: 'inaccuracy', loss: 0.04 })],
    workers: 1,
    seconds: 1,
    error: '',
  };

  it('counts best and good together, and lists the worst moves first', () => {
    expect(countGrades(run)).toEqual({ good: 1, inaccuracy: 1, mistake: 0, blunder: 1 });
    expect(worstMoves(run).map((r) => r.state)).toEqual([20, 30]);
  });

  it('finds the move just made', () => {
    expect(reviewAt(run, 21)).toBe(run.reviews[1]);
    expect(reviewAt(run, 20)).toBeNull();
    expect([...byEvent(run).keys()]).toEqual([10, 20, 30]);
  });
});
