// The move review on the page: the move at the shown position with its grade,
// the better move and "why", and both moves marked on the board. Numbers
// come from grades.ts and setup.ts, words from why.ts.

import { getEdgeEndpoints, getVertexCoords, HEX_SIZE, hexToPixel } from '@platform/utils/hexLayout';
import type { OpenGame } from '../engine';
import { eventTextOf, possessive } from '../events';
import { complete, GRADE_LABEL, GRADE_MARK, reviewAt, shown, worstMoves, type ActionJson, type Grade, type GradeRun, type MoveReview } from '../grades';
import { verdict, type Review as SetupReview, type SetupRun } from '../setup';
import { gradeOfLoss, setupGrades } from '../summary';
import type { Topology } from '../types';
import { position } from '../view';
import { whyText, type Names } from '../why';
import { Chip, seatName } from './GamePanels';
import { Move } from './Move';

// The viewBox of catan-project's Board, so the overlay lands on its corners.
const EXTENT = HEX_SIZE * 5.3;
const VIEW_BOX = `${-EXTENT} ${-EXTENT} ${EXTENT * 2} ${EXTENT * 2}`;

const pct = (x: number) => (x > 0 && x < 0.01 ? 'under 1%' : `${Math.round(100 * x)}%`);
const pct1 = (x: number) => `${(100 * x).toFixed(1)}%`;

/** The grade as a word, for a move on its own. */
const GRADE_NAME: Record<Grade, string> = {
  best: 'Best move',
  good: 'Good move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

/** A grade as the chess-style mark, coloured by grade. */
export function GradeMark({ grade }: { grade: Grade }) {
  const g = shown(grade);
  return (
    <span className={`grade-mark ${g}`} title={GRADE_LABEL[g]}>
      {GRADE_MARK[g]}
    </span>
  );
}

/** Where a move happens on the board, if anywhere: a corner, a side or a hex. */
function Spot({ a, topo, color, dashed }: { a: ActionJson; topo: Topology; color: string; dashed?: boolean }) {
  const t = a.target ?? -1;
  const dash = dashed ? '6 5' : undefined;
  if ((a.kind === 'build_settlement' || a.kind === 'upgrade_city') && topo.nodes[t]) {
    const p = getVertexCoords(position(topo.nodes[t]));
    return <circle cx={p.x} cy={p.y} r={17} fill="none" stroke={color} strokeWidth={4} strokeDasharray={dash} />;
  }
  if (a.kind === 'build_road' && topo.edges[t]) {
    const [p, q] = getEdgeEndpoints(position(topo.edges[t]));
    return <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={color} strokeWidth={9} strokeLinecap="round" strokeDasharray={dash} opacity={0.85} />;
  }
  if (a.kind === 'move_robber' && topo.hexes[t]) {
    const h = topo.hexes[t];
    const p = hexToPixel({ q: h.q, r: h.r, s: -h.q - h.r });
    return <circle cx={p.x} cy={p.y} r={HEX_SIZE * 0.62} fill="none" stroke={color} strokeWidth={5} strokeDasharray={dash} />;
  }
  return null;
}

/** Drawn over the board while a graded move is shown: the best move dashed white, the move played in the player's colour. */
export function BestMoveSpot({ run, pos, topo, color }: { run: GradeRun | null; pos: number; topo: Topology; color: string }) {
  const review = reviewAt(run, pos);
  if (!review || shown(review.grade) === 'good') return null;
  return (
    <svg className="board best-move" viewBox={VIEW_BOX} aria-label="The best move">
      <Spot a={review.played} topo={topo} color={color} />
      <Spot a={review.best} topo={topo} color="#fff" dashed />
    </svg>
  );
}

/** The move at the shown position: what happened, and its grade when it is one the review grades. */
export function MoveCard({ game, run, setup, names, pos, focus, onSeek }: MoveCardProps) {
  const state = game.state(pos);
  const event = pos > 0 ? game.record.events[pos - 1] : null;
  // Of the move: after "ends the turn" the state is already in the next one.
  const turn = event?.turn ?? state.turn;
  const reviewed = run?.reviews.find((r) => r && r.state === pos - 1);
  const settlement = setup?.moves.findIndex((m) => m.state === pos - 1) ?? -1;
  const placed = settlement >= 0 ? setup?.reviews[settlement] : undefined;
  const waiting = !reviewed && run?.decisions.some((d) => d.state === pos - 1);
  const opening = setupGrades(setup, focus);
  const found = reviewed?.grade ?? opening.get(pos - 1);
  const grade = found ? shown(found) : null;
  // The marks to jump between: the decisions worth a second look.
  const marks = [
    ...[...opening].flatMap(([at, g]) => (shown(g) !== 'good' ? [at + 1] : [])),
    ...(run?.reviews ?? []).flatMap((r) => (r && shown(r.grade) !== 'good' ? [r.state + 1] : [])),
  ];
  const before = marks.filter((p) => p < pos).pop();
  const after = marks.find((p) => p > pos);
  return (
    <div className={`panel move-card ${grade ?? ''}`}>
      <div className="move-card-head">
        <span className="muted small">{turn < 2 * names.players.length ? 'Setup' : `Turn ${turn}`}</span>
        {state.dice && (
          <span className="dice-pair" aria-label={`rolled ${state.dice[0] + state.dice[1]}`}>
            <span className="die">{state.dice[0]}</span>
            <span className="die">{state.dice[1]}</span>
          </span>
        )}
      </div>
      <p className="move-card-event">
        {event ? (
          <>
            <Chip seat={event.seat} players={names.players} />
            <b>{seatName(names.players, event.seat)}</b> {eventTextOf(event, names.players)}
          </>
        ) : (
          'Start of the game'
        )}
      </p>
      {!event && !complete(run) && <p className="muted small">Grading every decision. The costliest one opens here when that is done.</p>}
      {reviewed && <Verdict review={reviewed} names={names} />}
      {placed && <SettlementVerdict review={placed} names={names} />}
      {waiting && <p className="muted small">Grading this move…</p>}
      {!reviewed && !placed && !waiting && event && (
        <p className="muted small">
          {event.seat === focus ? 'Nothing to grade: there was no choice here, or it did not matter.' : `Not ${possessive(seatName(names.players, focus)).toLowerCase() === 'your' ? 'your' : possessive(seatName(names.players, focus))} move.`}
        </p>
      )}
      <div className="move-card-jump">
        <button type="button" disabled={before === undefined} onClick={() => before !== undefined && onSeek(before)}>
          ← Previous mistake
        </button>
        <button type="button" disabled={after === undefined} onClick={() => after !== undefined && onSeek(after)}>
          Next mistake →
        </button>
      </div>
    </div>
  );
}

interface MoveCardProps {
  game: OpenGame;
  run: GradeRun | null;
  setup: SetupRun | null;
  names: Names;
  pos: number;
  focus: number;
  onSeek: (pos: number) => void;
}

/** The chance after the move played as a bar, and what the best move adds to it. */
function ChanceBar({ played, best }: { played: number; best: number }) {
  return (
    <div className="chance-bar" role="img" aria-label={`${pct(played)} chance to win after this move, ${pct(best)} after the best one`}>
      <span className="chance-played" style={{ width: pct1(played) }} />
      <span className="chance-lost" style={{ width: pct1(Math.max(0, best - played)) }} />
    </div>
  );
}

function Verdict({ review, names }: { review: MoveReview; names: Names }) {
  const g = shown(review.grade);
  const why = whyText(review, names);
  const { played_value: played, best_value: best } = review;
  return (
    <>
      <p className="verdict-line">
        <GradeMark grade={review.grade} /> <strong>{GRADE_NAME[review.grade]}</strong>
        <span className="muted">{g === 'good' ? `${pct(Math.max(played, best))} to win` : `${pct(played)} to win instead of ${pct(best)}`}</span>
      </p>
      <ChanceBar played={played} best={g === 'good' ? played : best} />
      {g !== 'good' && (
        <p>
          Better:{' '}
          <b className="best-move-text">
            <Move a={review.best} names={names} than={review.played} />
          </b>
        </p>
      )}
      {why && <p className="why">{why}</p>}
    </>
  );
}

function SettlementVerdict({ review, names }: { review: SetupReview; names: Names }) {
  if (!review.done || !review.loss || review.played < 0) return <p className="muted small">Comparing every corner…</p>;
  const best = review.candidates[review.best];
  const played = review.candidates[review.played];
  const grade = verdict(review) === 'loss' ? gradeOfLoss(review.loss.loss) : 'good';
  return (
    <>
      <p className="verdict-line">
        <GradeMark grade={grade} /> <strong>{GRADE_NAME[grade]}</strong>
        <span className="muted">
          {shown(grade) === 'good' ? `${pct(played.value)} to win` : `${pct(played.value)} to win instead of ${pct(best.value)}`}
        </span>
      </p>
      <ChanceBar played={played.value} best={shown(grade) === 'good' ? played.value : best.value} />
      {shown(grade) !== 'good' && (
        <p>
          Better:{' '}
          <b className="best-move-text">
            <Move a={{ kind: 'build_settlement', target: best.node }} names={names} />
          </b>
          , the dashed ring. Green corners are close to the best, red ones far behind.
        </p>
      )}
    </>
  );
}

/** The decisions that cost a player the most, each with the better move and why, for the start page. */
export function KeyMoves({ run, names, onSeek, count = 3 }: { run: GradeRun; names: Names; onSeek: (pos: number) => void; count?: number }) {
  return (
    <div className="key-moves">
      {worstMoves(run, count).map((r) => (
        <button type="button" key={r.state} className={`key-move panel move-card ${shown(r.grade)}`} onClick={() => onSeek(r.state + 1)} title="Show this move on the board">
          <p className="muted small">Turn {r.turn}</p>
          <p className="move-card-event">
            <b>{seatName(names.players, r.seat)}</b> played: <Move a={r.played} names={names} />
          </p>
          <Verdict review={r} names={names} />
        </button>
      ))}
    </div>
  );
}
