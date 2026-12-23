// The review: a finished game (the one just played, a file, an example, or
// the one another page hands over) step by step, with every decision of one
// player graded.

import { useEffect, useMemo, useRef, useState } from 'react';
import { readRecord } from '../adapters';
import { GameBoard } from '../components/GameBoard';
import { MoveLog, Scoreboard } from '../components/GamePanels';
import { Summary } from '../components/Summary';
import { LuckPanel, WinChart } from '../components/WinChances';
import { useWinChances } from '../chances';
import { SetupHeat, SetupPanel } from '../components/SetupReview';
import { BestMoveSpot, MoveCard } from '../components/MoveReview';
import { byEvent, useMoveGrades } from '../grades';
import { PLAYER_COLORS } from '@platform/utils/labels';
import { focusMove, useSetupReview } from '../setup';
import { EXAMPLES, exampleRecord } from '../engine';
import { expectsHandoff, receiveFromOpener } from '../handoff';
import { useOpenGame, usePlayback } from '../hooks';
import { reviewSeat, runnerUp, turnStart } from '../nav';
import type { GameRecord } from '../types';
import { expectsPlayed, finishedDeclined, finishedGame } from '../play/saved';
import { REPO_URL } from '../facts';

const SPEEDS = [0.5, 1, 2, 4];

interface Source {
  text: string;
  label: string;
  /** The seat to review: the player who asked for it (from the game page), or the example's. */
  seat?: number;
  /** Events the play page answered for the person: they get no grade. */
  skip?: number[];
}

/** An example game opens on the player who came closest without winning: the most to learn from. */
const example = (text: string, label: string): Source => ({ text, label, seat: runnerUp(JSON.parse(text) as GameRecord) });

export function Replay() {
  const [source, setSource] = useState<Source | null>(null);
  const [message, setMessage] = useState('');
  const { game, topo, error } = useOpenGame(source?.text ?? null);
  const playback = usePlayback(game);
  // Whose review it is: picked on the page, else the seat the game page
  // named, else the first person in the game. A new record starts over.
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [source]);
  const focus = picked ?? (game ? reviewSeat(game.record.players, source?.seat) : 0);
  const board = useRef<HTMLElement>(null);
  const { pos, go, playing, setPlaying, speed, setSpeed } = playback;
  // Monte Carlo in Web Workers, started as soon as a record opens.
  const chances = useWinChances(game ? (source?.text ?? null) : null);
  // The setup review, in its own workers, also from the start.
  const setup = useSetupReview(game ? (source?.text ?? null) : null, focus);
  // Every decision of the player in focus graded, also from the start.
  const grades = useMoveGrades(game ? (source?.text ?? null) : null, focus, focus === source?.seat ? source.skip : undefined);
  const marks = useMemo(() => byEvent(grades), [grades]);

  // Opened by the game page ("Review this game"): wait for its record.
  // Otherwise the example opens by itself, so the tab is never empty.
  const [waiting, setWaiting] = useState(() => expectsHandoff(location.hash));
  useEffect(() => {
    const showExample = () =>
      exampleRecord().then(
        (text) => setSource((s) => s ?? example(text, EXAMPLES[0].label)),
        (e) => setMessage(`Cannot load the example game: ${e.message}`),
      );
    const played = expectsPlayed(location.hash) ? finishedGame() : null;
    if (played) {
      setSource({ text: played, label: 'Your game', seat: 0, skip: finishedDeclined() });
      return;
    }
    if (!expectsHandoff(location.hash)) {
      void showExample();
      return;
    }
    const stop = receiveFromOpener((h, origin) => {
      setWaiting(false);
      if (h.type === 'catan-review:error') {
        setMessage(`The game page could not send the game: ${h.message}`);
        return;
      }
      const label = h.label ?? `a game from ${new URL(origin).host}`;
      readRecord(h.record).then(
        ({ text }) => {
          setSource({ text, label, seat: h.seat });
          setMessage('');
        },
        (e) => setMessage(`${label}: cannot read it, because ${e instanceof Error ? e.message : String(e)}.`),
      );
    });
    if (!stop) {
      setWaiting(false);
      setMessage('This link waits for a game from the page that opened it, and no page did. Here is the example game instead.');
      void showExample();
      return;
    }
    // The game page answers within a second; after that it was probably closed.
    const late = setTimeout(() => {
      setWaiting((w) => {
        if (w) setMessage('The game page has not sent the game. Is its tab still open? Try "Review this game" again.');
        return false;
      });
    }, 15000);
    return () => {
      stop();
      clearTimeout(late);
    };
  }, []);

  const openFile = async (file: File) => {
    try {
      setSource({ text: (await readRecord(await file.arrayBuffer())).text, label: file.name });
      setMessage('');
    } catch (e) {
      setMessage(`${file.name}: cannot read it, because ${e instanceof Error ? e.message : String(e)}.`);
    }
  };

  // A file dropped anywhere on the page opens.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (file) void openFile(file);
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);

  useEffect(() => {
    if (!game) return;
    const keys: Record<string, () => number> = {
      ArrowLeft: () => pos - 1,
      ArrowRight: () => pos + 1,
      PageUp: () => turnStart(game.record.events, pos, -1),
      PageDown: () => turnStart(game.record.events, pos, 1),
      Home: () => 0,
      End: () => Infinity,
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setPlaying(!playing);
        return;
      }
      const to = keys[e.key];
      if (to) {
        e.preventDefault();
        setPlaying(false);
        go(to());
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [game, pos, go, playing, setPlaying]);

  const step = (to: number) => {
    setPlaying(false);
    go(to);
  };
  const togglePlay = () => {
    if (!game) return;
    if (!playing && pos >= game.stateCount - 1) go(0);
    setPlaying(!playing);
  };

  // The heat map of the setup settlement at this move, if there is one.
  // Else the best move, while a graded move of the player in focus is shown.
  const heat = () => {
    if (!topo || !game) return null;
    const m = setup ? focusMove(setup.moves, pos) : null;
    const review = m === null ? undefined : setup?.reviews[m];
    if (setup && m !== null && review) return <SetupHeat review={review} move={setup.moves[m]} topo={topo} players={game.record.players} />;
    return <BestMoveSpot run={grades} pos={pos} topo={topo} color={PLAYER_COLORS[game.record.players[focus]?.color] ?? '#888'} />;
  };

  const shownError = message || (error && `${source?.label}: ${error}`) || (game?.error && `${source?.label}: the engine stopped early: ${game.error}`);

  const names = game && topo ? { players: game.record.players, board: game.board, topo } : null;
  const reviewed = grades?.seat === focus ? grades : null;
  // On a phone the board may be out of sight when something above or below it is clicked.
  const show = (to: number) => {
    step(to);
    board.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  return (
    <>
      <div className="review-bar">
        <h1>{source?.label === 'Your game' ? 'Your game, reviewed' : 'Game review'}</h1>
        <div className="open">
          <a className="button primary" href="./play.html">
            Play a game
          </a>
          <label className="button" htmlFor="file" title="A .json or .json.gz record of catan-project; you can also drop one anywhere on the page">
            Open a file
          </label>
          <input
            id="file"
            type="file"
            accept=".json,.gz,application/json,application/gzip"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void openFile(file);
              e.target.value = '';
            }}
          />
          <select
            aria-label="Example games"
            value=""
            onChange={(e) => {
              const picked = EXAMPLES.find((x) => x.file === e.target.value);
              if (!picked) return;
              exampleRecord(picked.file).then(
                (text) => {
                  setSource(example(text, picked.label));
                  setMessage('');
                },
                (err) => setMessage(`Cannot load ${picked.label}: ${err.message}`),
              );
            }}
          >
            <option value="" disabled>
              Example games
            </option>
            {EXAMPLES.map((x) => (
              <option key={x.file} value={x.file}>
                {x.label} ({x.note})
              </option>
            ))}
          </select>
        </div>
      </div>

      {(shownError || grades?.error || setup?.error || chances?.error) && (
        <p className="message error" role="status">
          {shownError || `The review stopped: ${grades?.error || setup?.error || chances?.error}`}
        </p>
      )}

      {game && topo && names ? (
        <>
          <Summary
            record={game.record}
            names={names}
            focus={focus}
            chances={chances}
            setup={setup}
            grades={reviewed}
            pos={pos}
            onSeek={show}
          />
          <div className="viewer">
            <section className="board-pane" ref={board}>
              <GameBoard game={game} topo={topo} pos={pos} overlay={heat()} />
              <div className="controls">
                <button type="button" title="Start (Home)" aria-label="Start" className="wide-only" onClick={() => step(0)}>
                  ⏮
                </button>
                <button type="button" title="Previous turn (Page Up)" aria-label="Previous turn" onClick={() => step(turnStart(game.record.events, pos, -1))}>
                  ⏪
                </button>
                <button type="button" title="Previous move (←)" aria-label="Previous move" onClick={() => step(pos - 1)}>
                  ◀
                </button>
                <button type="button" className="play" title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
                  {playing ? '❚❚' : '▶'}
                </button>
                <button type="button" title="Next move (→)" aria-label="Next move" onClick={() => step(pos + 1)}>
                  ▶❘
                </button>
                <button type="button" title="Next turn (Page Down)" aria-label="Next turn" onClick={() => step(turnStart(game.record.events, pos, 1))}>
                  ⏩
                </button>
                <button type="button" title="End (End)" aria-label="End" className="wide-only" onClick={() => step(Infinity)}>
                  ⏭
                </button>
                <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed" className="wide-only">
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
              </div>
            </section>
            <aside className="side">
              <MoveCard game={game} run={reviewed} setup={setup} names={names} pos={pos} focus={focus} onSeek={step} />
              <Scoreboard
                state={game.state(pos)}
                players={game.record.players}
                focus={focus}
                onFocus={setPicked}
              />
              <MoveLog game={game} pos={pos} marks={marks} onPick={step} />
            </aside>
            <WinChart
              run={chances}
              players={game.record.players}
              stateCount={game.stateCount}
              pos={pos}
              focus={focus}
              onSeek={step}
              graded={reviewed?.reviews ?? []}
            />
          </div>
          <section className="charts">
            <SetupPanel run={setup} players={game.record.players} pos={pos} focus={focus} onSeek={show} />
            <LuckPanel run={chances} players={game.record.players} focus={focus} />
          </section>
          <Method />
        </>
      ) : waiting && !shownError ? (
        <p className="message" role="status">
          Waiting for the game from the page that opened this one…
        </p>
      ) : (
        !shownError && <div className="board-area placeholder viewer-placeholder" aria-busy="true" />
      )}
    </>
  );
}

/** How the numbers come about, for whoever wants to know; folded away. */
function Method() {
  return (
    <details className="panel method">
      <summary>How the grades are made</summary>
      <ul>
        <li>
          Every move you could have made is tried: the engine makes it, then plays the game out to the end, thousands of times, with bots
          in every seat. The share of those games you win is your chance to win after that move.
        </li>
        <li>
          Hidden cards are drawn from what you could have known at that moment, never from the real hands. A move is not punished for a card
          you could not see.
        </li>
        <li>
          The grade is the chance to win you gave up against the best move: an inaccuracy from 3%, a mistake from 6%, a blunder from 12%.
          Differences the playouts cannot tell from noise count as good.
        </li>
        <li>
          A turn is judged as a whole: if you made the strong move a step later in the same turn, the step before it is not held against
          you.
        </li>
        <li>Offers the game declined for you are not graded: they were not your decisions.</li>
        <li>
          Accuracy sums the game up on a scale of 100, with lichess's formula. A chess score and a Catan score do not compare.
        </li>
        <li>The grades were checked on games between bots, not yet on a large set of games between people. Take a close call as a hint.</li>
      </ul>
      <p className="small muted">
        The long version: <a href={`${REPO_URL}/blob/main/docs/move-review.md`}>how a move is graded</a>,{' '}
        <a href={`${REPO_URL}/blob/main/docs/accuracy.md`}>how accuracy is computed</a>.
      </p>
    </details>
  );
}
