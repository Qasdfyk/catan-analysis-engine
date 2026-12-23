// The landing page, for players: play a game, then see whether it was the
// dice or your decisions. The example game replays on the board while its
// review, computed ahead of time (scripts/review-example.mjs), follows along:
// the chance curve, the luck split, and the heat map of the setup while the
// settlements go down.

import { useEffect, useState } from 'react';
import { PLAYER_COLORS } from '@platform/utils/labels';
import { GameBoard } from '../components/GameBoard';
import { SetupHeat, SetupPanel } from '../components/SetupReview';
import { KeyMoves } from '../components/MoveReview';
import { LuckPanel, WinChart } from '../components/WinChances';
import { exampleRecord, type OpenGame } from '../engine';
import { CORRECTNESS, PLATFORM_URL, REPO_URL, SPEED } from '../facts';
import { useOpenGame, usePlayback } from '../hooks';
import { exampleReview, type ExampleReview } from '../review';
import { focusMove } from '../setup';
import type { Topology } from '../types';
import { fmt } from '../components/Charts';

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

const HOW = [
  {
    title: 'Play',
    text: 'You against three bots, first to 10 points, right here in the browser. The normal bots plan and trade; the hard ones play the game out before every move.',
  },
  {
    title: 'See what decided it',
    text: 'Your chance to win over the whole game, how much of it the dice gave or took, and the turn where it changed.',
  },
  {
    title: 'Learn from your moves',
    text: 'Every decision graded against the best one, from the opening settlements to trades and discards, with the better move on the board and why it is better.',
  },
];

const BUILDING_BLOCKS = [
  {
    icon: '⬡',
    title: 'Rules as bitmasks',
    text: `The rules are C++20 with the board as 64- and 128-bit masks: ${fmt(SPEED[2].gamesPerSecond)} whole games a second on one core, which is what playing out thousands of games per move needs.`,
  },
  {
    icon: '≡',
    title: 'Checked against the original',
    text: `A difference test runs the engine and catan-project's Python rules side by side after every action. It covers ${Math.round(CORRECTNESS.coverage * 100)}% of the Python rules and caught ${CORRECTNESS.mutantsCaught} of ${CORRECTNESS.mutants} planted bugs.`,
  },
  {
    icon: '◈',
    title: 'Same engine in the browser',
    text: 'Emscripten compiles the same C++ to WebAssembly, and Web Workers run the playouts in parallel, so the review needs no server.',
  },
];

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
            Play Catan against bots, then see every move you made graded: what the dice decided, which decisions cost you the game,
            and what you should have done instead.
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
            <h2>The example game, reviewed</h2>
            <p>
              {loser} led for most of this game and lost by a point. The chart follows the board above; click it to jump. Your own
              games get the same review, computed on your computer.
            </p>
          </div>
          <WinChart run={review.chances} players={game.record.players} stateCount={game.stateCount} pos={pos} focus={focus} onSeek={go} />
          <div className="charts">
            <LuckPanel run={review.chances} players={game.record.players} focus={focus} />
            <SetupPanel run={review.setup} players={game.record.players} pos={pos} focus={focus} onSeek={go} />
          </div>
          <div className="section-head sub">
            <h3>Every decision, graded</h3>
            <p>
              The three moves that cost {loser} the most, as the review explains them to the player. Each is judged only on what{' '}
              {loser} could see at the time.
            </p>
          </div>
          <KeyMoves run={review.grades} names={{ players: game.record.players, board: game.board, topo }} onSeek={go} />
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>How it works</h2>
        </div>
        <ol className="how">
          {HOW.map((h, i) => (
            <li className="panel" key={h.title}>
              <span className="how-step">{i + 1}</span>
              <h3>{h.title}</h3>
              <p>{h.text}</p>
            </li>
          ))}
        </ol>
        <p className="panel-foot">
          To play against friends, run <a href={PLATFORM_URL}>catan-project ↗</a>, the multiplayer game this site takes its rules and board from. Its
          games open here with one click.
        </p>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>How it is built</h2>
        </div>
        <div className="blocks">
          {BUILDING_BLOCKS.map((b) => (
            <div className="panel block" key={b.title}>
              <div className="block-icon" aria-hidden="true">
                {b.icon}
              </div>
              <h3>{b.title}</h3>
              <p>{b.text}</p>
            </div>
          ))}
        </div>
        <p className="panel-foot">
          <a href="#/engine">Speed, tests and bots →</a>
        </p>
      </section>
    </>
  );
}
