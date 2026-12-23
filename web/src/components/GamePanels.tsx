// What the board does not show: the players' hands, points and awards, and
// the list of moves. All of it is read from one engine state.

import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PLAYER_COLORS } from '@platform/utils/labels';
import type { OpenGame } from '../engine';
import { eventTextOf, isTradeTalk } from '../events';
import { GRADE_LABEL, GRADE_MARK, shown, type MoveReview } from '../grades';
import { DEV_CARDS, RESOURCES, type GameState, type RecordPlayer } from '../types';

export function seatName(players: RecordPlayer[], seat: number | null): string {
  return seat === null ? '' : (players[seat]?.name ?? `seat ${seat}`);
}

export function Chip({ seat, players }: { seat: number; players: RecordPlayer[] }) {
  return <span className="chip" style={{ background: PLAYER_COLORS[players[seat]?.color] ?? '#888' }} />;
}

function Cards({ counts, dim = true }: { counts: number[]; dim?: boolean }) {
  return (
    <span className="cards">
      {RESOURCES.map((r, i) => (
        <span key={r} className={`res ${r}${dim && counts[i] === 0 ? ' none' : ''}`} title={r}>
          {counts[i]}
        </span>
      ))}
    </span>
  );
}

/** "hard bot", or for a zoo bot its trading personality (its archetype is in the name). */
export function botTag(player: RecordPlayer): string {
  if (player.bot_style) return `zoo · ${player.bot_style.personality}`;
  return `${player.bot_level ?? ''} bot`.trim();
}

/** Everyone at a glance, points, cards and awards. A click reviews that player. */
export function Scoreboard({
  state,
  players,
  focus,
  onFocus,
}: {
  state: GameState;
  players: RecordPlayer[];
  /** Whose review it is. */
  focus: number;
  onFocus: (seat: number) => void;
}) {
  return (
    <div className="panel scoreboard" role="group" aria-label="Players: pick whose moves to review">
      {state.players.map((p, seat) => {
        const info = players[seat];
        const dev = DEV_CARDS.flatMap((c, i) => {
          const n = p.dev_cards[i] + p.new_dev_cards[i];
          return n > 0 ? [`${n}× ${c.replace(/_/g, ' ')}`] : [];
        });
        const held = p.dev_cards.reduce((a, n, i) => a + n + p.new_dev_cards[i], 0);
        return (
          <button
            type="button"
            key={seat}
            className={`score-row${seat === focus ? ' on' : ''}${state.current === seat && !state.game_over ? ' to-move' : ''}`}
            aria-pressed={seat === focus}
            style={{ '--seat': PLAYER_COLORS[info?.color] ?? '#888' } as CSSProperties}
            onClick={() => onFocus(seat)}
            title={seat === focus ? 'The review is of this player' : `Review ${seatName(players, seat)} instead`}
          >
            <span className="score-name">
              <strong>{info?.name ?? `seat ${seat}`}</strong>
              {info?.kind === 'bot' && <span className="tag">{botTag(info)}</span>}
            </span>
            <span className="points">
              {p.points}
              {p.hidden_points > 0 && (
                <span className="hidden-points" title="victory point cards">
                  +{p.hidden_points}
                </span>
              )}
            </span>
            <Cards counts={p.resources} />
            <span className="score-extra small muted">
              {held > 0 && <span title={dev.join(', ')}>{held} dev</span>}
              <span title="longest road" className={state.longest_road === seat ? 'award' : ''}>
                road {state.road_lengths[seat]}
              </span>
              <span title="knights played" className={state.largest_army === seat ? 'award' : ''}>
                army {p.knights}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Every move of the game, by turn. Built once per game (and per new grade); only the highlight follows pos. */
const MoveList = memo(function MoveList({
  game,
  marks,
  onPick,
}: {
  game: OpenGame;
  marks?: Map<number, MoveReview>;
  onPick: (pos: number) => void;
}) {
  const players = game.record.players;
  const items: ReactNode[] = [];
  let turn = -1;
  game.record.events.forEach((e, i) => {
    // A heading above the first event of every turn after the setup.
    if (e.action === 'roll_dice' && e.turn !== turn) {
      turn = e.turn;
      items.push(
        <li key={`t${i}`} className="turn">
          Turn {e.turn}
        </li>,
      );
    }
    const graded = marks?.get(i);
    const g = graded && shown(graded.grade);
    items.push(
      <li key={i} data-i={i} className={`event${isTradeTalk(e) ? ' talk' : ''}${g ? ' graded' : ''}`} onClick={() => onPick(i + 1)}>
        <Chip seat={e.seat} players={players} />
        <b>{seatName(players, e.seat)}</b> {eventTextOf(e, players)}
        {g && (
          <span className={`grade-mark ${g}`} title={GRADE_LABEL[g]}>
            {GRADE_MARK[g]}
          </span>
        )}
      </li>,
    );
  });
  return <>{items}</>;
});

export function MoveLog({
  game,
  pos,
  marks,
  onPick,
}: {
  game: OpenGame;
  pos: number;
  /** Grades of the player the review is for, by event index. */
  marks?: Map<number, MoveReview>;
  onPick: (pos: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [showTalk, setShowTalk] = useState(false);

  // Highlighting by hand: re-rendering 500 rows on every step of autoplay is wasted work.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    el.querySelector('.current')?.classList.remove('current');
    const current = el.querySelector<HTMLElement>(`[data-i="${pos - 1}"]`);
    if (current) {
      current.classList.add('current');
      // Scroll the list only, never the page.
      const top = current.offsetTop - el.offsetTop;
      if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - current.offsetHeight) {
        el.scrollTop = top - el.clientHeight / 2;
      }
    }
  }, [pos, game, marks]);

  return (
    <div className="panel log-panel">
      <div className="log-head">
        <h3>Moves</h3>
        <label>
          <input type="checkbox" checked={showTalk} onChange={(e) => setShowTalk(e.target.checked)} /> trade offers
        </label>
      </div>
      <ol ref={list} className={`log${showTalk ? '' : ' hide-talk'}`}>
        <MoveList game={game} marks={marks} onPick={onPick} />
      </ol>
    </div>
  );
}
