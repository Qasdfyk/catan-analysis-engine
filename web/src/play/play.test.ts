// The play page without its screen: the rules, the bots and a saved game,
// with both real WebAssembly modules, run in Node.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OpenGame, loadEngine } from '../engine';
import type { GameRecord } from '../types';
import { LEVELS, moveDelay, safeMove, type BotMove } from './bots';
import { expectsPlayed, finishedGame, forgetGame, REVIEW_LINK, savedGame, saveFinished, saveGame } from './saved';
import { Table } from './table';

const rules = readFileSync(new URL('../wasm/catan_table.wasm', import.meta.url));
const SEATS = [{ name: 'You' }, ...['Ada', 'Boole', 'Turing'].map((name) => ({ name, bot: 'hard' }))];

async function newTable(seed = 7) {
  const table = await Table.load(rules);
  table.open('TEST01', SEATS, { seed, firstSeat: 0 });
  return table;
}

/** Lets the bots play for everyone (no seat is the person's) until the game or `events` ends. */
async function playOn(table: Table, events = Infinity): Promise<GameRecord> {
  const engine = await loadEngine();
  for (;;) {
    const record = table.record();
    if (record.result || record.events.length >= events) return record;
    const move = JSON.parse(engine.tableMove(JSON.stringify(record), -1, 0, 0, 1)) as BotMove | null;
    if (!move) throw new Error('nobody has a move');
    table.act(move.seat, move);
  }
}

describe('the play page', () => {
  it('plays a whole game that the engine replays to the same result', async () => {
    const record = await playOn(await newTable());
    expect(record.source).toBe('browser');
    expect(Math.max(...record.result!.victory_points)).toBeGreaterThanOrEqual(10);
    const game = new OpenGame(await loadEngine(), JSON.stringify(record));
    try {
      expect(game.error).toBe('');
      expect(game.state(game.stateCount - 1).winner).toBe(record.result!.winner_seat);
    } finally {
      game.close();
    }
  });

  it('takes a game up where a reload left it', async () => {
    const before = await newTable();
    await playOn(before, 120);
    const after = await Table.load(rules);
    after.resume(before.record());
    const state = (t: Table) => {
      const { public: shown, private: hand } = t.view(0);
      return { players: shown.players, phase: shown.game?.turn_phase, bank: shown.game?.bank, hand };
    };
    expect(state(after)).toEqual(state(before));
    expect((await playOn(after)).result).not.toBeNull();
  });

  it("refuses a move against the rules in the rules' own words, and changes nothing", async () => {
    const table = await newTable();
    const before = table.record();
    expect(() => table.act(1, { action: 'roll_dice', payload: {} })).toThrow(/\w+/);
    expect(table.record()).toEqual(before);
  });

  it('never shows the person the hands of the bots', async () => {
    const table = await newTable();
    await playOn(table, 150);
    const { public: shown } = table.view(0);
    for (const player of shown.players) expect(player).not.toHaveProperty('resources');
  });

  it('waits for the person', async () => {
    const engine = await loadEngine();
    const record = JSON.stringify((await newTable()).record());
    for (const { iterations, milliseconds } of Object.values(LEVELS)) {
      expect(engine.tableMove(record, 0, iterations, milliseconds, 1)).toBe('null');
    }
  });

  it('gives every move time to be seen, and a stuck bot a way out', () => {
    expect(moveDelay('build_city')).toBeGreaterThan(moveDelay('respond_trade'));
    expect(safeMove(2, true).action).toBe('cancel_trade');
    expect(safeMove(2, false).action).toBe('end_turn');
  });
});

describe('saved games', () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    };
  };

  it('keeps a game over a reload until it is given up', async () => {
    const store = memory();
    const record = (await newTable()).record();
    saveGame({ record, level: 'hard' }, store);
    expect(savedGame(store)).toEqual({ record, level: 'hard' });
    forgetGame(store);
    expect(savedGame(store)).toBeNull();
  });

  it('starts anew when what is kept is broken or the browser keeps nothing', () => {
    const store = memory();
    store.setItem('catan-play:game', '{"record":');
    expect(savedGame(store)).toBeNull();
    const blocked = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(savedGame(blocked)).toBeNull();
    expect(saveFinished({} as GameRecord, blocked)).toBe(false);
  });

  it('hands the finished game to the review', async () => {
    const store = memory();
    const record = (await newTable()).record();
    expect(saveFinished(record, store)).toBe(true);
    expect(JSON.parse(finishedGame(store)!)).toEqual(record);
    expect(expectsPlayed(REVIEW_LINK.slice(REVIEW_LINK.indexOf('#')))).toBe(true);
    expect(expectsPlayed('#/replay')).toBe(false);
  });
});
