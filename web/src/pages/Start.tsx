// The landing page, for players: play a game, then see whether it was the
// dice or your decisions. The example game replays on the board while its
// review, computed ahead of time (scripts/review-example.mjs), follows along:
// the chance curve, the costliest mistake, and the heat map of the setup
// while the settlements go down.

import { useEffect, useState } from 'react';
import { PLAYER_COLORS } from '@platform/utils/labels';
import { GameBoard } from '../components/GameBoard';
import { SetupHeat } from '../components/SetupReview';
import { KeyMoves } from '../components/MoveReview';
import { WinChart } from '../components/WinChances';
import { exampleRecord, type OpenGame } from '../engine';
import { PLATFORM_URL, REPO_URL } from '../facts';
import { useOpenGame, usePlayback } from '../hooks';
import { exampleReview, type ExampleReview } from '../review';
import { focusMove } from '../setup';
import { resultText } from '../summary';
import type { Topology } from '../types';

function LiveBoard({ game, topo, pos, review }: { game: OpenGame; topo: Topology; pos: number; review: ExampleReview | null }) {
  const state = game.state(pos);
  const players = game.record.players;
  // While a setup settlement is shown, the board says how good each corner was.
  const m = review ? focusMove(review.setup.moves, pos) : null;
  const setupReview = m === null ? undefined : review?.setup.reviews[m];
  const heat =
    review && m !== null && setupReview ? <SetupHeat review={setupReview} move={review.setup.moves[m]} topo={topo} players={players} /> : null;
  return (
    <a className="live-board" href="#/replay" title="Open this game in the replay viewer">
      <GameBoard game={game} topo={topo} pos={pos} overlay={heat} />
      <div className="live-caption">
        <span className="live-dot" /> {heat ? 'Reviewing the setup' : 'Replaying the example game'} · turn {state.turn}
      </div>
      <div className="live-score">
        {state.players.map((p, seat) => (
          <span key={seat} className={state.current === seat ? 'on' : ''}>
            <span className="chip" style={{ background: PLAYER_COLORS[players[seat].color] }} />
            {players[seat].name} <b>{p.points}</b>
          </span>
        ))}
      </div>
    </a>
  );
}

export function Start() {
  const [text, setText] = useState<string | null>(null);
  const [review, setReview] = useState<ExampleReview | null>(null);
  useEffect(() => {
    exampleRecord().then(setText, () => {});
    exampleReview().then(setReview, () => {});
  }, []);
  const { game, topo } = useOpenGame(text);
  const { pos, go } = usePlayback(game, { autoplay: true, loop: true });
  // The review of the player who lost by a point: the one with a story.
  const focus = review?.grades.seat ?? 0;
  const loser = game?.record.players[focus]?.name;

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">Catan with a post-game review</p>
          <h1>Was it the dice, or your decisions?</h1>
          <p className="lede">
            Play Catan against three bots. Afterwards see what the dice did, which of your moves cost the most, and what would have been
            better.
          </p>
          <div className="cta">
            <a className="button primary" href="./play.html">
              Play against bots
            </a>
            <a className="button" href="#/replay">
              See a review
            </a>
            <a className="button ghost" href={REPO_URL}>
              Source on GitHub ↗
            </a>
          </div>
        </div>
        {game && topo ? <LiveBoard game={game} topo={topo} pos={pos} review={review} /> : <div className="board-area placeholder" aria-busy="true" />}
      </section>

      {game && topo && review && (
        <section className="section example-review">
          <div className="section-head">
            <h2>One game, reviewed</h2>
            <p>
              {resultText(game.record, focus)}. This is {loser}'s chance to win, with every mistake marked, and the one that cost the most.
            </p>
          </div>
          <WinChart
            run={review.chances}
            players={game.record.players}
            stateCount={game.stateCount}
            pos={pos}
            focus={focus}
            onSeek={go}
            graded={review.grades.reviews}
          />
          <KeyMoves run={review.grades} names={{ players: game.record.players, board: game.board, topo }} onSeek={go} count={1} />
          <p className="panel-foot">
            <a href="#/replay">The whole review →</a>
          </p>
        </section>
      )}

      <p className="start-foot muted">
        The game's rules and the engine run in your browser. <a href="#/engine">How the engine works</a>. To play with friends, run{' '}
        <a href={PLATFORM_URL}>catan-project ↗</a>.
      </p>
    </>
  );
}
