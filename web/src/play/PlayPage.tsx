// A game against three bots, in the page: catan-project's own game screen on
// top of the rules and the bots compiled to WebAssembly. No server.

import { GameScreen } from '@platform/components/GameScreen';
import type { Player } from '@platform/types/game';
import { PLAYER_COLORS } from '@platform/utils/labels';
import { useState } from 'react';
import tableUrl from '../wasm/catan_table.wasm?url';
import { LEVELS, type Level } from './bots';
import { REVIEW_LINK } from './saved';
import { HUMAN, usePlay } from './usePlay';

const loadRules = () =>
  fetch(tableUrl).then((response) => {
    if (!response.ok) throw new Error(`the rules did not load (HTTP ${response.status})`);
    return response.arrayBuffer();
  });

const openReview = () => location.assign(REVIEW_LINK);

export function PlayPage() {
  const play = usePlay(loadRules);
  const state = play.room?.publicState;
  const mine = play.room?.privateState;

  if (play.failed) {
    return (
      <main className="center-page">
        <div className="card">
          <h1>Something went wrong</h1>
          <p className="form-error" role="alert">{play.failed}</p>
          <button className="primary" onClick={() => location.reload()}>Reload the page</button>
        </div>
      </main>
    );
  }
  if (!play.room || !state || !mine) return <NewGame loading={play.loading} onStart={play.start} />;

  return (
    <GameScreen
      key={state.room_id}
      state={state}
      mine={mine}
      room={play.room}
      onReview={openReview}
      autoDecline={play.autoDecline}
      menu={<Leave onLeave={play.leave} over={state.status === 'finished'} />}
      gameOver={(winner, close) => (
        <GameOver winner={winner} players={state.players as Player[]} onClose={close} onNewGame={play.leave} />
      )}
    />
  );
}

function NewGame({ loading, onStart }: { loading: boolean; onStart: (level: Level) => void }) {
  const [level, setLevel] = useState<Level>('normal');
  return (
    <main className="center-page">
      <div className="card">
        <h1>Play Catan</h1>
        <p className="muted">You against three bots, first to 10 points. After the game, every move you made gets a grade.</p>
        <div className="levels" role="radiogroup" aria-label="How strong the bots are">
          {(Object.keys(LEVELS) as Level[]).map((id) => (
            <label key={id} className="level">
              <input type="radio" name="level" checked={level === id} onChange={() => setLevel(id)} />
              <span>
                <strong>{LEVELS[id].label}</strong>
                <span className="muted">{LEVELS[id].about}</span>
              </span>
            </label>
          ))}
        </div>
        <button className="primary big" disabled={loading} onClick={() => onStart(level)}>
          {loading ? 'Loading…' : 'Start the game'}
        </button>
        <a href="./index.html">Back to the site</a>
      </div>
    </main>
  );
}

/** Leaving throws the game away, so it asks first. */
function Leave({ over, onLeave }: { over: boolean; onLeave: () => void }) {
  const [asking, setAsking] = useState(false);
  if (over) return <button className="link" onClick={onLeave}>New game</button>;
  if (!asking) return <button className="link" onClick={() => setAsking(true)}>Give up</button>;
  return (
    <span className="leave">
      End this game?
      <button className="link" onClick={onLeave}>Yes</button>
      <button className="link" onClick={() => setAsking(false)}>No</button>
    </span>
  );
}

interface GameOverProps {
  winner: Player;
  players: Player[];
  onClose: () => void;
  onNewGame: () => void;
}

function GameOver({ winner, players, onClose, onNewGame }: GameOverProps) {
  const ranking = [...players].sort((a, b) => b.victory_points - a.victory_points);
  return (
    <div className="overlay">
      <div className="card" role="dialog" aria-label="Game over">
        <h1>{winner.seat === HUMAN ? 'You won!' : `${winner.name} won`}</h1>
        <ol className="ranking">
          {ranking.map((player) => (
            <li key={player.seat}>
              <span className="swatch" style={{ background: PLAYER_COLORS[player.color] }} />
              <span className="player-name">{player.name}</span>
              <strong>{player.victory_points} VP</strong>
            </li>
          ))}
        </ol>
        <div className="review-offer">
          <span>Was it the dice, or your decisions?</span>
          <button className="primary" onClick={openReview}>Review this game</button>
        </div>
        <div className="button-row">
          <button onClick={onClose}>See the board</button>
          <button onClick={onNewGame}>New game</button>
        </div>
      </div>
    </div>
  );
}
