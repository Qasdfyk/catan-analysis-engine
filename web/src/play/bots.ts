// The bots of the play page: the C++ engine asked for their next move, the
// way catan-project's server asks catan_expert, with the record so far.

import type { GameRecord } from '../types';
import type { Move } from './table';

export type Level = 'normal' | 'hard';

/** What each choice on the page means to the engine and to the record. */
export const LEVELS: Record<Level, { label: string; about: string; recordLevel: string; iterations: number; milliseconds: number }> = {
  normal: {
    label: 'Normal',
    about: 'Plans its buildings, trades and chases the leader with the robber.',
    recordLevel: 'hard',
    iterations: 0,
    milliseconds: 0,
  },
  hard: {
    label: 'Hard',
    about: 'Plays the game out hundreds of times before every move.',
    recordLevel: 'expert',
    iterations: 1600,
    milliseconds: 900,
  },
};

export interface BotMove extends Move {
  seat: number;
}

/** How long a move stays on screen before the next: people follow building, not paperwork. */
export function moveDelay(action: string): number {
  switch (action) {
    case 'respond_trade':
      return 350;
    case 'confirm_trade':
    case 'cancel_trade':
    case 'end_turn':
      return 450;
    default:
      return 800;
  }
}

/**
 * What a bot does when the rules refuse its move, so a game can never get
 * stuck: it withdraws its offer or ends its turn, like the platform's bots.
 */
export function safeMove(seat: number, offerIsOpen: boolean): BotMove {
  return { seat, action: offerIsOpen ? 'cancel_trade' : 'end_turn', payload: {} };
}

interface Answer {
  id: number;
  move?: BotMove | null;
  error?: string;
}

/** Asks the engine in a Web Worker, so a search never freezes the page. */
export class Bots {
  private readonly worker = new Worker(new URL('./bots-worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, (answer: Answer) => void>();
  private asked = 0;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<Answer>) => {
      this.waiting.get(e.data.id)?.(e.data);
      this.waiting.delete(e.data.id);
    };
  }

  /** The next move of a bot, or null while the table waits for the person in `human`. */
  async next(record: GameRecord, human: number, level: Level): Promise<BotMove | null> {
    const id = ++this.asked;
    const { iterations, milliseconds } = LEVELS[level];
    const answer = await new Promise<Answer>((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ id, record: JSON.stringify(record), human, iterations, milliseconds, seed: record.events.length + 1 });
    });
    if (answer.error) throw new Error(answer.error);
    return answer.move ?? null;
  }

  close() {
    this.worker.terminate();
  }
}
