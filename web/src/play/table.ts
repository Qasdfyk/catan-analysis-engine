// The game server, inside the page: catan-project's rules (Rust) compiled to
// WebAssembly (scripts/build-table.sh, server/rules-wasm there). It checks
// and applies every move, draws the dice, and answers with the same views the
// server sends its players, so the game's own screens run on it.

import type { PrivateState, PublicState } from '@platform/types/game';
import type { GameRecord } from '../types';

interface TableModule {
  memory: WebAssembly.Memory;
  table_buffer(length: number): number;
  table_call(): number;
  table_answer(): number;
}

export interface Move {
  action: string;
  payload: Record<string, unknown>;
}

export interface TableView {
  public: PublicState;
  private: PrivateState;
}

export interface Seat {
  name: string;
  /** The bot's level; absent for the person. */
  bot?: string;
}

/** Someone offers a trade that `seat` has not answered yet. */
export function offerToAnswer(view: TableView, seat: number): boolean {
  const offer = view.public.game?.trade_offer;
  return !!offer && offer.proposer_seat !== seat && ![...offer.accepted_seats, ...offer.declined_seats].includes(seat);
}

const now = () => new Date().toISOString().replace(/\.\d+Z$/, '+00:00');
/** A whole number JSON carries exactly. */
const newSeed = () => {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return (high % 2 ** 21) * 2 ** 32 + low;
};

/** One game. A refused move throws an Error with the rules' own words. */
export class Table {
  private constructor(private readonly module: TableModule) {}

  /** Compiles the module; `source` is the wasm file. */
  static async load(source: BufferSource): Promise<Table> {
    const { instance } = await WebAssembly.instantiate(source, {});
    return new Table(instance.exports as unknown as TableModule);
  }

  private call(message: object): unknown {
    const input = new TextEncoder().encode(JSON.stringify(message));
    const at = this.module.table_buffer(input.length);
    new Uint8Array(this.module.memory.buffer, at, input.length).set(input);
    const length = this.module.table_call();
    // The memory may have grown during the call, so its buffer is read again
    const output = new Uint8Array(this.module.memory.buffer, this.module.table_answer(), length);
    const answer = JSON.parse(new TextDecoder().decode(output)) as { ok?: unknown; error?: string };
    if (answer.error !== undefined) throw new Error(answer.error);
    return answer.ok;
  }

  open(gameId: string, seats: Seat[], { seed = newSeed(), firstSeat = Math.floor(Math.random() * seats.length) } = {}) {
    this.call({ call: 'open', table: { game_id: gameId, seed, started_at: now(), first_seat: firstSeat, seats } });
  }

  /** Takes up a game from its record, for instance after a reload. */
  resume(record: GameRecord) {
    this.call({ call: 'resume', record, seed: newSeed() });
  }

  act(seat: number, { action, payload }: Move) {
    this.call({ call: 'act', seat, action, payload, now: now() });
  }

  view(seat: number): TableView {
    return this.call({ call: 'view', seat }) as TableView;
  }

  record(): GameRecord {
    return this.call({ call: 'record' }) as GameRecord;
  }
}
