// The top of the review: the game in one glance (summary.ts), each fact a
// click away from the board.

import type { ChanceRun } from '../chances';
import { possessive } from '../events';
import { complete, GRADE_LABEL, GRADE_MARK, shown, type GradeRun, type ShownGrade } from '../grades';
import type { SetupRun } from '../setup';
import { balance, balanceText, costliest, resultText, tally, turningPoint, type Costly } from '../summary';
import type { GameRecord } from '../types';
import type { Names } from '../why';
import { Move } from './Move';
import { GradeMark } from './MoveReview';

const BAD: ShownGrade[] = ['inaccuracy', 'mistake', 'blunder'];

interface Props {
  record: GameRecord;
  names: Names;
  focus: number;
  chances: ChanceRun | null;
  setup: SetupRun | null;
  grades: GradeRun | null;
  pos: number;
  onSeek: (pos: number) => void;
}

/** A decision that cost the game: the move, the better one, the price. */
function CostlyMove({ move, names, on, onSeek }: { move: Costly; names: Names; on: boolean; onSeek: (pos: number) => void }) {
  return (
    <li>
      <button type="button" className={`costly ${shown(move.grade)}${on ? ' on' : ''}`} onClick={() => onSeek(move.pos)}>
        <GradeMark grade={move.grade} />
        <span className="costly-text">
          <span className="muted small">{move.when}</span>
          <b>
            <Move a={move.played} names={names} />
          </b>
          <span className="small muted">
            better:{' '}
            <span className="better">
              <Move a={move.best} names={names} than={move.played} />
            </span>
          </span>
        </span>
        <span className="costly-loss mono">−{Math.round(100 * move.loss)}%</span>
      </button>
    </li>
  );
}

export function Summary({ record, names, focus, chances, setup, grades, pos, onSeek }: Props) {
  const seats = record.players.length;
  const { counts, total: judged } = tally(grades, setup, focus);
  const total = grades?.decisions.length ?? 0;
  const graded = grades?.reviews.filter(Boolean).length ?? 0;
  const split = balance(chances, seats, focus);
  const turning = turningPoint(chances, seats, focus);
  const setupDone = !!setup && setup.moves.every((m, i) => m.seat !== focus || setup.reviews[i]?.done);
  const done = complete(grades) && setupDone;
  const costly = costliest(grades, setup, focus);
  const whose = possessive(record.players[focus]?.name ?? '');
  const whoTurns = turning && possessive(record.players[turning.seat]?.name ?? '').toLowerCase() === 'your';
  return (
    <section className="summary panel" aria-label="Summary">
      <div className="summary-score">
        <span className="summary-good mono">
          {graded > 0 ? counts.good : '–'}
          {done && <span>/{judged}</span>}
        </span>
        <span className="muted small">{done ? 'good decisions' : `grading ${graded} of ${total || '…'}`}</span>
        <span className="summary-counts">
          {BAD.filter((g) => counts[g] > 0).map((g) => (
            <span key={g} title={GRADE_LABEL[g]} className="mono small">
              <span className={`grade-mark ${g}`}>{GRADE_MARK[g]}</span> {counts[g]}
            </span>
          ))}
        </span>
      </div>
      <div className="summary-story">
        <h2>{resultText(record, focus)}</h2>
        <p>{split ? balanceText(split) : 'Playing the game out to see what the dice did…'}</p>
        {turning && (
          <p>
            Turning point:{' '}
            <button type="button" className="link" onClick={() => onSeek(turning.pos)}>
              turn {turning.turn}, {whoTurns ? 'your turn' : `${possessive(record.players[turning.seat]?.name ?? '')} turn`}
            </button>
            . {whose} chance went from {Math.round(100 * turning.from)}% to {Math.round(100 * turning.to)}%,{' '}
            {turning.dice ? 'mostly by the roll' : 'mostly by the moves'}.
          </p>
        )}
      </div>
      <div className="summary-costly">
        <h3>Costliest decisions</h3>
        {costly.length > 0 ? (
          <ol>
            {costly.map((m) => (
              <CostlyMove key={m.pos} move={m} names={names} on={pos === m.pos} onSeek={onSeek} />
            ))}
          </ol>
        ) : (
          <p className="muted small">{done ? 'None: every decision was best or good.' : 'Grading the decisions…'}</p>
        )}
      </div>
    </section>
  );
}
