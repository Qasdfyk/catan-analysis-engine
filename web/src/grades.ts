// The move review on the page: every decision of the player the review is
// for, graded in Web Workers (grades-worker.ts) by the engine's review
// (include/catan/review.hpp): the chance to win after the best move and
// after the move played, the loss between them with its error, a grade, and
// the facts behind "why" (why.ts puts them into words).
//
// Each worker grades whole decisions, one at a time, in the order of the
// game, so the move list fills in from the first turn on. A player's grades
// are kept while the page stays on the game: picking another player and
// back does not start over.

import { useEffect, useState } from 'react';
import { workerCount } from './chances';
import { loadEngine } from './engine';

/** catan_review's defaults: 32 playouts a move to start, 2 finalists, 800 to confirm. */
export const BUDGET = { first: 32, finalists: 2, confirm: 800 } as const;
export const REVIEW_SEED = 1;

export type Grade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

/** A move as action_json writes it (record.cpp). */
export interface ActionJson {
  kind: string;
  target?: number;
  first?: string;
  second?: string;
  /** Cards by resource, in the order of RESOURCES. */
  give?: number[];
  get?: number[];
  accept?: boolean;
}

/** Where the points of a player come from (PointSource of golden.hpp). */
export type PointSource = 'settlements' | 'cities' | 'longest_road' | 'largest_army' | 'victory_cards';

/** explain() of review.hpp: the facts behind "why", for an inaccuracy or worse. */
export type Why = Measured &
  (| { kind: 'wins_now'; best_now: number; played_now: number }
  | { kind: 'robber'; best_hex: number; played_hex: number; best_blocks: number[]; played_blocks: number[]; leader: number }
  | { kind: 'victim'; best_victim: number; played_victim: number; points: number[]; cards: number[] }
  | { kind: 'longest_road' }
  | { kind: 'largest_army' }
  | { kind: 'points'; best_points: number; played_points: number }
  | { kind: 'production'; node: number; city: boolean; pips: number; numbers: number[]; played_pips: number }
  | { kind: 'port'; node: number; port: string }
  | { kind: 'enables'; builds: string[] }
  | { kind: 'road_spot'; node: number; pips: number; numbers: number[] }
  | { kind: 'road_length'; best_length: number; played_length: number; holder: number; holder_length: number }
  | { kind: 'ended_turn' }
  | { kind: 'dev_card'; unseen: number; points: number; knights: number; my_knights: number; holder: number; holder_knights: number }
  | { kind: 'discard'; keeps: string[] }
  | { kind: 'trade'; accepted: boolean; proposer: number; points: number; builds: string[]; breaks: string[] }
  | { kind: 'later' });

/** What the playouts measured about the move played (every kind but wins_now). */
export interface Measured {
  /** What the player ends up with less of: a share of playouts for the two awards, else a number. */
  shift?: { source: PointSource; best: number; played: number };
  /** The opponent who wins more often after it. */
  rival?: { seat: number; best: number; played: number };
}

/** review_json() of review.hpp plus "why". Values are chances to win, 0..1. */
export interface MoveReview {
  /** State before the move; the move is event `state` of the record. */
  state: number;
  seat: number;
  turn: number;
  played: ActionJson;
  best: ActionJson;
  played_value: number;
  best_value: number;
  /** best_value − played_value; 0 when the move played is the best. */
  loss: number;
  /** Standard error of the loss, from pairs of playouts. */
  error: number;
  grade: Grade;
  within_noise: boolean;
  best_now: number;
  played_now: number;
  candidates: number;
  playouts: number;
  /** Confirmation playouts behind each value. */
  confirmed: number;
  /** The player's next decision came in the same turn, nothing left to chance in between. */
  leads_on: boolean;
  /** The value of the move played was raised by what the player could still do (settle_turns). */
  settled: boolean;
  why: Why | null;
}

/** reviewDecisionsJson(): the decisions the review grades. */
export interface Decision {
  state: number;
  turn: number;
  kind: string;
}

export interface GradeRun {
  seat: number;
  decisions: Decision[];
  /** reviews[k] of decisions[k], settled turn by turn, as they come in. */
  reviews: (MoveReview | undefined)[];
  workers: number;
  seconds: number;
  error: string;
  /** Computed ahead of time (the start page's example), not in this browser. */
  precomputed?: boolean;
}

/**
 * Best and good are shown as one grade: when two moves are within a couple of
 * points, which one the review ranks first is a coin toss (docs/move-review.md).
 */
export type ShownGrade = 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export const shown = (g: Grade): ShownGrade => (g === 'best' ? 'good' : g);
export const SHOWN_GRADES: ShownGrade[] = ['good', 'inaccuracy', 'mistake', 'blunder'];
export const GRADE_LABEL: Record<ShownGrade, string> = {
  good: 'best or good',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  blunder: 'blunder',
};
/** The marks chess annotators use. */
export const GRADE_MARK: Record<ShownGrade, string> = { good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };

/** Reviews by event index (the move list's numbering), for the marks in the list. */
export function byEvent(run: GradeRun | null): Map<number, MoveReview> {
  const out = new Map<number, MoveReview>();
  run?.reviews.forEach((r) => r && out.set(r.state, r));
  return out;
}

/** The review of the move just made (event pos − 1), null when it is not a graded one. */
export function reviewAt(run: GradeRun | null, pos: number): MoveReview | null {
  return run?.reviews.find((r) => r?.state === pos - 1) ?? null;
}

/** Decisions per shown grade, among those graded so far. */
export function countGrades(run: GradeRun | null): Record<ShownGrade, number> {
  const out: Record<ShownGrade, number> = { good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  run?.reviews.forEach((r) => r && out[shown(r.grade)]++);
  return out;
}

/** The moves that lost the most, inaccuracies and worse, biggest first. */
export function worstMoves(run: GradeRun | null, count = 5): MoveReview[] {
  const bad = (run?.reviews ?? []).filter((r): r is MoveReview => !!r && shown(r.grade) !== 'good');
  return bad.sort((a, b) => b.loss - a.loss || a.state - b.state).slice(0, count);
}

/** Every decision has its final grade. */
export const complete = (run: GradeRun | null): boolean =>
  !!run && run.decisions.length > 0 && run.reviews.filter(Boolean).length === run.decisions.length;

/**
 * The reviews the page shows, from the workers' own: a move is worth at least
 * the best its player could still do in the same turn (settle_turns in
 * review.hpp). Where that next decision is not graded yet, the move waits
 * for it rather than show a grade that may still change.
 */
export function settled(raw: (MoveReview | undefined)[], settle: (reviews: string) => string): (MoveReview | undefined)[] {
  const out: (MoveReview | undefined)[] = [];
  for (let from = 0; from < raw.length; from++) {
    if (!raw[from]) continue;
    let to = from;
    while (raw[to + 1]) to++;
    const answer = JSON.parse(settle(JSON.stringify(raw.slice(from, to + 1)))) as MoveReview[] | { failed: string };
    if (!Array.isArray(answer)) throw new Error(answer.failed);
    // The last one of the stretch may lead on to one still being graded.
    let last = to;
    while (last >= from && raw[last]?.leads_on) last--;
    for (let k = from; k <= last; k++) out[k] = answer[k - from];
    from = to;
  }
  return out;
}

/** The decisions left after `skip`, with their numbers in the full list. */
export function gradedDecisions(all: Decision[], skip: readonly number[]): { decisions: Decision[]; numbers: number[] } {
  const numbers = all.map((_, k) => k).filter((k) => !skip.includes(all[k].state));
  return { numbers, decisions: numbers.map((k) => all[k]) };
}

// --- Running it ----------------------------------------------------------------

function spawn(): Worker {
  return new Worker(new URL('./grades-worker.ts', import.meta.url), { type: 'module' });
}

// Reviews already computed, as the workers sent them, per record and seat, while the page lives.
interface Kept {
  /** The worker's number of each decision: it counts the skipped ones too. */
  numbers: number[];
  decisions: Decision[];
  raw: (MoveReview | undefined)[];
  seconds: number;
}
const kept = new Map<string, Kept>();
const NOTHING: readonly number[] = [];
const keyOf = (text: string, seat: number) => `${seat}:${text.length}:${text.slice(0, 64)}:${text.slice(-256)}`;

/**
 * Grades every decision of `seat` in a record in the background as soon as
 * it opens, except those at the events in `skip`: answers the play page gave
 * for the person. They are answers to someone else's offer, outside the
 * player's own turn, so no other decision settles with them. Another seat stops the workers of the old one; what they had
 * finished is kept.
 */
export function useMoveGrades(recordText: string | null, seat: number, skip: readonly number[] = NOTHING): GradeRun | null {
  const [run, setRun] = useState<GradeRun | null>(null);

  useEffect(() => {
    setRun(null);
    if (!recordText) return;
    const key = `${skip.length}:${keyOf(recordText, seat)}`;
    let live: Kept | null = kept.get(key) ?? null;
    const before = live?.seconds ?? 0;
    const isDone = () => !!live && live.raw.filter(Boolean).length === live.decisions.length;
    // Decisions are long jobs (about a second each), so all cores help; the
    // chance curve and the setup review share them for the first minute.
    const n = workerCount();
    const workers = isDone() ? [] : Array.from({ length: n }, spawn);
    const t0 = performance.now();
    let stopped = false;
    let gone = false;
    let error = '';
    let order: number[] = [];
    let next = 0;
    let frame = 0;
    const engine = loadEngine();
    const publish = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        void engine.then((e) => {
          if (gone) return;
          const { decisions, raw, seconds } = live ?? { decisions: [], raw: [], seconds: 0 };
          setRun({ seat, decisions, reviews: settled(raw, e.settleReviews), workers: n, seconds, error });
        });
      });
    };
    const stop = () => {
      stopped = true;
      workers.forEach((w) => w.terminate());
    };
    const fail = (message: string) => {
      error = message;
      publish();
      stop();
    };
    const give = (w: Worker) => {
      if (live && next < order.length) w.postMessage({ k: live.numbers[order[next++]], seed: REVIEW_SEED, budget: BUDGET });
    };

    if (workers.length === 0) publish();
    workers.forEach((w) => {
      w.onerror = (e) => {
        e.preventDefault();
        fail(e.message || 'the review worker could not be loaded');
      };
      w.onmessage = (msg: MessageEvent) => {
        if (stopped) return;
        const data = msg.data as { error?: string; decisions?: Decision[]; k?: number; review?: MoveReview };
        if (typeof data.error === 'string') return fail(data.error);
        if (data.decisions) {
          if (!live) {
            const graded = gradedDecisions(data.decisions, skip);
            live = { ...graded, raw: [], seconds: 0 };
            kept.set(key, live);
          }
          const { raw } = live;
          if (order.length === 0) order = live.decisions.map((_, k) => k).filter((k) => !raw[k]);
          publish();
          if (isDone()) stop();
          else give(w);
          return;
        }
        if (data.review && data.k !== undefined && live) {
          live.raw[live.numbers.indexOf(data.k)] = data.review;
          live.seconds = before + (performance.now() - t0) / 1000;
          publish();
          if (isDone()) stop();
          else give(w);
        }
      };
      w.postMessage({ open: recordText, seat });
    });
    return () => {
      gone = true;
      stop();
      cancelAnimationFrame(frame);
    };
  }, [recordText, seat, skip]);

  return run;
}
