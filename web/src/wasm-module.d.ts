// Types for the module Emscripten builds from wasm/bindings.cpp. Embind
// objects live in the WebAssembly heap: call delete() when done with one,
// the JavaScript garbage collector does not free C++ memory.
declare module '@engine' {
  export interface Replay {
    eventCount(): number;
    stateCount(): number;
    error(): string;
    stateJson(i: number): string;
    boardJson(): string;
    chancePointsJson(): string;
    winChances(state: number, first: number, count: number, seed: number): string;
    setupMovesJson(): string;
    setupReviewStep(move: number, seed: number, first: number, finalists: number, confirm: number): string;
    mctsDecisionsJson(count: number): string;
    mctsSearch(k: number, count: number, iterations: number, seed: number, worker: number, c: number, prior: number): string;
    reviewDecisionsJson(seat: number): string;
    reviewMove(seat: number, k: number, seed: number, first: number, finalists: number, confirm: number): string;
    delete(): void;
  }
  export interface EngineModule {
    Replay: new (recordText: string) => Replay;
    topologyJson(): string;
    /** "" on success, else why the archive was refused. */
    setElites(json: string): string;
    /** Reviews of one player in the order of the game (a JSON array of reviewMove's answers), settled turn by turn. */
    settleReviews(reviews: string): string;
    /** The next move of a bot in a running game, "null" while it waits for the person (bots.ts). */
    tableMove(recordText: string, human: number, iterations: number, milliseconds: number, seed: number): string;
    selfplay(games: number, players: number, seed: number): string;
    zooSelfplay(games: number, players: number, seed: number): string;
  }
  const createEngine: (overrides?: object) => Promise<EngineModule>;
  export default createEngine;
}
