// Runs the engine's bots off the main thread (bots.ts asks). A message
// {id, record, human, iterations, milliseconds, seed} is answered with
// {id, move}, or {id, error}.

import elitesText from '../../../data/elites.json?raw';
import { loadEngine } from '../engine';

let ready: ReturnType<typeof prepare> | null = null;

async function prepare() {
  const engine = await loadEngine();
  // The searching bot expects opponents of many styles, not three of itself
  const refused = engine.setElites(elitesText);
  if (refused) throw new Error(`elites: ${refused}`);
  return engine;
}

self.onmessage = async (msg: MessageEvent) => {
  const { id, record, human, iterations, milliseconds, seed } = msg.data;
  try {
    ready ??= prepare();
    const engine = await ready;
    const move = JSON.parse(engine.tableMove(record, human, iterations, milliseconds, seed));
    if (move?.failed) throw new Error(move.failed);
    self.postMessage({ id, move });
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
