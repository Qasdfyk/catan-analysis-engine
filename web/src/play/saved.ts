// The game being played and the last one finished, kept in this browser: a
// reload does not lose a game, and the review page opens the finished one.

import type { GameRecord } from '../types';
import type { Level } from './bots';

export interface SavedGame {
  record: GameRecord;
  level: Level;
  /** The answers the page gave for the person, by event: see `declinesOffers`. */
  declined?: number[];
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PLAYING = 'catan-play:game';
const FINISHED = 'catan-play:finished';
const FINISHED_DECLINED = 'catan-play:finished-declined';
const DECLINES = 'catan-play:decline-offers';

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
export function saveFinished(record: GameRecord, declined: number[] = [], store: Store = localStorage): boolean {
  return (
    attempt(() => {
      store.setItem(FINISHED, JSON.stringify(record));
      store.setItem(FINISHED_DECLINED, JSON.stringify(declined));
      return true;
    }) ?? false
  );
}

export function finishedGame(store: Store = localStorage): string | null {
  return attempt(() => store.getItem(FINISHED));
}

/** The events of the finished game the page answered by itself: no decision of the person, so no grade. */
export function finishedDeclined(store: Store = localStorage): number[] {
  return attempt(() => JSON.parse(store.getItem(FINISHED_DECLINED) ?? '[]') as number[]) ?? [];
}

/** Whether the page declines the bots' offers for the person. On until they say otherwise: three bots offer a lot. */
export function declinesOffers(store: Store = localStorage): boolean {
  return attempt(() => store.getItem(DECLINES)) !== 'off';
}

export function setDeclinesOffers(on: boolean, store: Store = localStorage) {
  attempt(() => store.setItem(DECLINES, on ? 'on' : 'off'));
}

/** The review page, told to open the game just played. */
export const REVIEW_LINK = './index.html#/replay?from=play';

/** "#/replay?from=play": the play page sent the visitor here. */
export function expectsPlayed(hash: string): boolean {
  return new URLSearchParams(hash.split('?')[1] ?? '').get('from') === 'play';
}
