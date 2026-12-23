// One game against the bots: the table (rules), the bots and the page's
// state, joined into the same RoomConnection the game's screens get from the
// server.

import type { RoomConnection } from '@platform/net/useRoom';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameRecord } from '../types';
import { Bots, LEVELS, moveDelay, safeMove, type BotMove, type Level } from './bots';
import { declinesOffers, forgetGame, saveFinished, saveGame, savedGame, setDeclinesOffers } from './saved';
import { offerToAnswer, Table, type Move, type TableView } from './table';

/** The person always sits here; who starts is drawn. */
export const HUMAN = 0;
const BOT_NAMES = ['Ada', 'Boole', 'Turing'];
const ERROR_VISIBLE_MS = 5000;
/** play.html?fast: bots move at once, for the test that plays whole games (scripts/play-e2e.mjs). */
const pace = new URLSearchParams(location.search).has('fast') ? 0 : 1;

/** All three bots play at the level just picked, so the screen need not name it by each. */
function asShown(view: TableView): TableView {
  const players = view.public.players.map((p) => ({ ...p, bot_level: null }));
  return { ...view, public: { ...view.public, players } };
}

export interface Play {
  /** Set once a game is on. */
  room: RoomConnection | null;
  /** Why the page cannot run a game at all. */
  failed: string;
  loading: boolean;
  start: (level: Level) => void;
  leave: () => void;
  record: () => GameRecord | null;
  /** The bots' offers are declined at once, without asking the person. */
  autoDecline: { on: boolean; set: (on: boolean) => void };
}

export function usePlay(loadRules: () => Promise<BufferSource>): Play {
  const table = useRef<Table | null>(null);
  const bots = useRef<Bots | null>(null);
  const level = useRef<Level>('normal');
  const declining = useRef(declinesOffers());
  /** The answers given for the person in this game, by event of the record. */
  const declined = useRef<number[]>([]);
  const [autoDeclines, setAutoDeclines] = useState(declining.current);
  const [view, setView] = useState<TableView | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (error === null) return;
    const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [error]);

  const show = useCallback(() => {
    const t = table.current;
    if (!t) return;
    if (declining.current && offerToAnswer(t.view(HUMAN), HUMAN)) {
      declined.current.push(t.record().events.length);
      t.act(HUMAN, { action: 'respond_trade', payload: { accept: false } });
    }
    const record = t.record();
    if (record.result) {
      saveFinished(record, declined.current);
      forgetGame();
    } else {
      saveGame({ record, level: level.current, declined: declined.current });
    }
    setView(asShown(t.view(HUMAN)));
  }, []);

  // Load the rules, and take up a game a reload interrupted.
  useEffect(() => {
    let gone = false;
    const workers = new Bots();
    bots.current = workers;
    loadRules()
      .then((source) => Table.load(source))
      .then((loaded) => {
        if (gone) return;
        table.current = loaded;
        const saved = savedGame();
        if (saved) {
          try {
            loaded.resume(saved.record);
            level.current = saved.level;
            declined.current = saved.declined ?? [];
            show();
          } catch {
            forgetGame(); // from another version of the rules: better a new game than none
          }
        }
        setLoading(false);
      })
      .catch((e: Error) => !gone && setFailed(e.message));
    return () => {
      gone = true;
      workers.close();
    };
  }, [loadRules, show]);

  const start = useCallback(
    (chosen: Level) => {
      level.current = chosen;
      declined.current = [];
      const bot = LEVELS[chosen].recordLevel;
      const id = Math.random().toString(36).slice(2, 8).toUpperCase();
      table.current?.open(id, [{ name: 'You' }, ...BOT_NAMES.map((name) => ({ name, bot }))]);
      setError(null);
      show();
    },
    [show],
  );

  const setAutoDecline = useCallback(
    (on: boolean) => {
      declining.current = on;
      setAutoDeclines(on);
      setDeclinesOffers(on);
      if (table.current?.view(HUMAN).public.status === 'playing') show(); // an offer on the table is answered too
    },
    [show],
  );

  const leave = useCallback(() => {
    forgetGame();
    setView(null);
  }, []);

  // Every new state may leave a bot to move. If the person acts first (an
  // answer to an offer), the state changes and the bots are asked again.
  const version = view?.public.version;
  const over = view?.public.status === 'finished';
  useEffect(() => {
    const t = table.current;
    if (!t || version === undefined || over) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const asked = performance.now();
    const play = (move: BotMove) => {
      try {
        t.act(move.seat, move);
      } catch (e) {
        console.error(`${move.action} of seat ${move.seat} was refused:`, e);
        const open = t.view(HUMAN).public.game?.trade_offer?.proposer_seat === move.seat;
        t.act(move.seat, safeMove(move.seat, open));
      }
      show();
    };
    bots.current?.next(t.record(), HUMAN, level.current).then(
      (move) => {
        if (stale || !move) return;
        timer = setTimeout(() => play(move), Math.max(0, pace * moveDelay(move.action) - (performance.now() - asked)));
      },
      (e: Error) => !stale && setFailed(`The bots stopped: ${e.message}`),
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [version, over, view?.public.room_id, show]);

  const send = useCallback(
    (action: string, payload: Move['payload'] = {}) => {
      try {
        table.current?.act(HUMAN, { action, payload });
        setError(null);
        show();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [show],
  );

  const room: RoomConnection | null = view && {
    connected: true,
    publicState: view.public,
    privateState: view.private,
    online: [0, 1, 2, 3],
    error,
    sessionLost: false,
    chat: [],
    send,
    sendChat: null,
  };
  return { room, failed, loading, start, leave, record: () => table.current?.record() ?? null, autoDecline: { on: autoDeclines, set: setAutoDecline } };
}
