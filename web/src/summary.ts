// The game in a few facts, for the top of the review: how it ended, how much
// of it was the dice, where it turned, and the decisions that cost the most.
// Everything comes from the runs the page already has (chances.ts, setup.ts,
// grades.ts); this file only picks and words it.

import { chancesFrom, completePasses, Kind, luckError, split, type ChanceRun } from './chances';
import { shown, type Grade, type GradeRun } from './grades';
import { verdict, type SetupRun } from './setup';
import type { GameRecord } from './types';
import { actionText, cornerText, type Names } from './why';

/** Losses at which a grade starts: GradeThresholds of review.hpp. */
export const THRESHOLDS = { inaccuracy: 0.03, mistake: 0.06, blunder: 0.12 } as const;

/** The grade of a settlement of the setup, whose own review has only a loss. */
export function gradeOfLoss(loss: number): Grade {
  if (loss < THRESHOLDS.inaccuracy) return 'good';
  if (loss < THRESHOLDS.mistake) return 'inaccuracy';
  return loss < THRESHOLDS.blunder ? 'mistake' : 'blunder';
}

/** The grades of a player's settlements of the setup, by state, as far as they are reviewed. */
export function setupGrades(setup: SetupRun | null, seat: number): Map<number, Grade> {
  const out = new Map<number, Grade>();
  setup?.moves.forEach((m, i) => {
    const r = setup.reviews[i];
    if (m.seat === seat && r?.done && r.loss) out.set(m.state, verdict(r) === 'loss' ? gradeOfLoss(r.loss.loss) : 'good');
  });
  return out;
}

export interface Costly {
  /** Where the board shows it: the state after the move. */
  pos: number;
  /** "Turn 12", or "Setup". */
  when: string;
  grade: Grade;
  loss: number;
  played: string;
  best: string;
}

/** The decisions that lost the most, the setup included, biggest first. */
export function costliest(grades: GradeRun | null, setup: SetupRun | null, seat: number, names: Names, count = 3): Costly[] {
  const out: Costly[] = [];
  for (const r of grades?.reviews ?? []) {
    if (!r || shown(r.grade) === 'good') continue;
    const { grade, loss } = r;
    out.push({ pos: r.state + 1, when: `Turn ${r.turn}`, grade, loss, played: actionText(r.played, names), best: actionText(r.best, names) });
  }
  const opening = setupGrades(setup, seat);
  setup?.moves.forEach((m, i) => {
    const r = setup.reviews[i];
    const grade = opening.get(m.state);
    if (!r?.loss || !grade || grade === 'good') return;
    const spot = (node: number) => `a settlement on ${cornerText(names, node)}`;
    out.push({ pos: m.state + 1, when: 'Setup', grade, loss: r.loss.loss, played: spot(m.node), best: spot(r.candidates[r.best].node) });
  });
  return out.sort((a, b) => b.loss - a.loss || a.pos - b.pos).slice(0, count);
}

export interface Turning {
  turn: number;
  /** Whose turn it was. */
  seat: number;
  /** The state to show: right after the roll. */
  pos: number;
  /** The chance of the player before the turn and after it. */
  from: number;
  to: number;
  /** More of the change came with the roll than with the moves after it. */
  dice: boolean;
}

/** The turn that moved the player's chance the most; null while the curve is rough, or in a game with no such turn. */
export function turningPoint(run: ChanceRun | null, seats: number, seat: number): Turning | null {
  if (!run || completePasses(run.counts, run.points.length).length < 3) return null;
  const chances = chancesFrom(run.counts, run.points.length, seats) as number[][];
  let top: Turning | null = null;
  run.points.forEach((p, i) => {
    if (p.kind !== Kind.AfterRoll || i === 0 || i + 1 >= run.points.length) return;
    const from = chances[i - 1][seat];
    const to = chances[i + 1][seat];
    if (top && Math.abs(to - from) <= Math.abs(top.to - top.from)) return;
    const rolled = chances[i][seat] - from;
    top = { turn: p.turn, seat: p.seat, pos: p.state, from, to, dice: Math.abs(rolled) > Math.abs(to - from - rolled) };
  });
  const found = top as Turning | null;
  return found && Math.abs(found.to - found.from) >= 0.05 ? found : null;
}

export interface Balance {
  /** What the dice and the decisions did to the player's chance, and the error of both. */
  dice: number;
  decisions: number;
  error: number;
}

/** The player's luck and decisions over the game; null until three passes say how far to trust them. */
export function balance(run: ChanceRun | null, seats: number, seat: number): Balance | null {
  if (!run) return null;
  const error = luckError(run.points, run.counts, seats);
  if (!error) return null;
  const s = split(run.points, chancesFrom(run.counts, run.points.length, seats) as number[][]);
  return { dice: s.luck[seat], decisions: s.decisions[seat], error: error[seat] };
}

/** "You won 10 – 8" or "Ada won; you had 7 points". */
export function resultText(record: GameRecord, seat: number): string {
  const result = record.result;
  const name = (s: number) => record.players[s]?.name ?? `seat ${s}`;
  const own = name(seat);
  if (!result || result.winner_seat === null) return 'The game was not finished';
  const points = result.victory_points;
  if (result.winner_seat === seat) {
    const second = Math.max(...points.filter((_, s) => s !== seat));
    return `${own} won ${points[seat]} to ${second}`;
  }
  return `${name(result.winner_seat)} won with ${points[result.winner_seat]} points, ${own === 'You' ? 'you' : own} had ${points[seat]}`;
}

const pp = (x: number) => Math.round(Math.abs(100 * x));
const points = (x: number) => `${pp(x)} ${pp(x) === 1 ? 'point' : 'points'}`;

/** What decided the game for the player, in one sentence that claims no more than the error allows. */
export function balanceText({ dice, decisions, error }: Balance): string {
  const sure = (x: number) => Math.abs(x) > 2 * error && pp(x) >= 3;
  const move = (x: number) => (x > 0 ? 'added' : 'cost');
  if (sure(dice) && sure(decisions)) {
    return Math.sign(dice) === Math.sign(decisions)
      ? `The dice ${move(dice)} ${points(dice)} of winning chance and the decisions another ${pp(decisions)}.`
      : `The dice ${move(dice)} ${points(dice)} of winning chance, the decisions ${move(decisions)} ${pp(decisions)}.`;
  }
  if (sure(decisions)) return `The dice were about even. The decisions ${move(decisions)} ${points(decisions)} of winning chance.`;
  if (sure(dice)) return `The dice ${move(dice)} ${points(dice)} of winning chance. The decisions came out about even.`;
  return 'Neither the dice nor the decisions stand out.';
}
