// The game being played and the last one finished, kept in this browser: a
// reload does not lose a game, and the review page opens the finished one.

import type { GameRecord } from '../types';
import type { Level } from './bots';

export interface SavedGame {
  record: GameRecord;
  level: Level;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PLAYING = 'catan-play:game';
const FINISHED = 'catan-play:finished';

/** localStorage throws where the browser blocks it; then nothing is kept. */
function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}

export function saveGame(game: SavedGame, store: Store = localStorage) {
  attempt(() => store.setItem(PLAYING, JSON.stringify(game)));
}

export function savedGame(store: Store = localStorage): SavedGame | null {
  return attempt(() => {
    const game = JSON.parse(store.getItem(PLAYING) ?? 'null') as SavedGame | null;
    return game?.record?.events ? game : null;
  });
}

export function forgetGame(store: Store = localStorage) {
  attempt(() => store.removeItem(PLAYING));
}

/** Hands a finished game to the review; false when the browser keeps nothing. */
export function saveFinished(record: GameRecord, store: Store = localStorage): boolean {
  return attempt(() => (store.setItem(FINISHED, JSON.stringify(record)), true)) ?? false;
}

export function finishedGame(store: Store = localStorage): string | null {
  return attempt(() => store.getItem(FINISHED));
}

/** The review page, told to open the game just played. */
export const REVIEW_LINK = './index.html#/replay?from=play';

/** "#/replay?from=play": the play page sent the visitor here. */
export function expectsPlayed(hash: string): boolean {
  return new URLSearchParams(hash.split('?')[1] ?? '').get('from') === 'play';
}
