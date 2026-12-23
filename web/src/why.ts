// Words for the move review: a move as a short phrase ("a city on 6·8·5"),
// "pips" being the dots under a number (how many of 36 rolls give it),
// and "why" from the facts the engine found (explain() in review.hpp).
//
// The engine picks the reason; this file says it, in one breath, or says
// nothing: a reason a player could not use ("0.8 settlements on average
// instead of 0.9") is left out, and the grade stands on its own. Each
// template states what the two moves do, never more: the grade itself comes
// from the playouts, and a template must not claim what they did not measure.
//
// "It" in a reason is the better move, which the page names just above.

import type { ActionJson, MoveReview, Why } from './grades';
import { RESOURCES, type BoardInfo, type RecordPlayer, type Topology } from './types';

export interface Names {
  players: RecordPlayer[];
  board: BoardInfo;
  topo: Topology;
}

const name = (n: Names, seat: number) => {
  const known = n.players[seat]?.name ?? `seat ${seat}`;
  return known === 'You' ? PERSON : known;
};

/** Stands for the person the play page calls "You", until the sentence is put together. */
const PERSON = '\u0001';
const PLURAL: Record<string, string> = { wins: 'win', holds: 'hold', has: 'have' };

/** Puts "you" where the person belongs, with its verb: "you win", not "you wins". */
const withPerson = (text: string): string =>
  text
    .replace(/\u0001 (wins|holds|has)\b/g, (_, verb: string) => `you ${PLURAL[verb]}`)
    .replace(/(^|[.:] )\u0001/g, '$1You')
    .replace(/\u0001/g, 'you')
    .replace(/(^|\. )you\b/g, '$1You');

/**
 * The reasons are written to the player whose move it is. For a review of
 * somebody else ("You" may be an opponent there) they speak of that player
 * by name instead.
 */
function toThirdPerson(text: string, who: string): string {
  return text
    .replace(/\b[Yy]ou (finish|end|have|hold)\b/g, (_, verb: string) => `${who} ${verb === 'have' ? 'has' : verb === 'finish' ? 'finishes' : `${verb}s`}`)
    .replace(/\b[Yy]ou\b/g, who)
    .replace(/\byours\b/g, 'theirs')
    .replace(/\bYours\b/g, 'Theirs')
    .replace(/\bYour\b/g, 'Their')
    .replace(/\byour\b/g, 'their');
}

/** A corner by the numbers around it, "6·8·5"; "the coast" where it has none. */
export function cornerText(n: Names, node: number): string {
  const numbers = (n.topo.nodes[node]?.hexes ?? []).map((h) => n.board.hexes[h]?.number ?? 0).filter((x) => x > 0);
  return numbers.length > 0 ? numbers.join('·') : 'the coast';
}

/** A hex by its number and terrain, "the 8 wheat"; "the desert". */
export function hexText(n: Names, hex: number): string {
  const h = n.board.hexes[hex];
  if (!h) return `hex ${hex}`;
  return h.terrain === 'desert' ? 'the desert' : `the ${h.number} ${h.terrain}`;
}

function cards(counts: number[] | undefined): string {
  const parts = (counts ?? []).flatMap((k, i) => (k > 0 ? [`${k} ${RESOURCES[i]}`] : []));
  return parts.length > 0 ? parts.join(' and ') : 'nothing';
}

/**
 * A move as a phrase that fits "Better: …" and "You played …". A road has no
 * name a player would know, so it is "a road", or "another road" next to the
 * road in `than`; the board shows which.
 */
export const actionText = (a: ActionJson, n: Names, than?: ActionJson): string =>
  a.kind === 'build_road' && than?.kind === 'build_road' ? 'another road' : withPerson(phrase(a, n)).replace(/^You/, 'you');

function phrase(a: ActionJson, n: Names): string {
  const t = a.target ?? -1;
  switch (a.kind) {
    case 'build_settlement':
      return `a settlement on ${cornerText(n, t)}`;
    case 'upgrade_city':
      return `a city on ${cornerText(n, t)}`;
    case 'build_road':
      return 'a road';
    case 'move_robber':
      return `the robber on ${hexText(n, t)}`;
    case 'steal':
      return `stealing from ${name(n, t)}`;
    case 'trade_with_bank':
      return `trading ${a.first} for ${a.second} with the bank`;
    case 'offer_trade':
      return `offering ${cards(a.give)} for ${cards(a.get)}`;
    case 'confirm_trade':
      return `the trade with ${name(n, t)}`;
    case 'buy_dev_card':
      return 'buying a development card';
    case 'play_knight':
      return 'playing a knight';
    case 'play_road_building':
      return 'playing road building';
    case 'play_year_of_plenty':
      return `playing year of plenty (${a.first}, ${a.second})`;
    case 'play_monopoly':
      return `playing monopoly on ${a.first}`;
    case 'end_turn':
      return 'ending the turn';
    case 'roll_dice':
      return 'rolling the dice first';
    case 'respond_trade':
      return a.accept ? 'accepting the offer' : 'declining the offer';
    case 'discard':
      return `discarding ${cards(a.give)}`;
    default:
      return a.kind.replace(/_/g, ' ');
  }
}

const pct = (x: number) => `${Math.round(100 * x)}%`;
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
const all = (xs: number[]) => (xs.length < 2 ? `${xs[0] ?? ''}` : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const article = (x: string) => (x === 'city' || x === 'settlement' || x === 'road' || x === 'development card' ? `a ${x}` : x);
const sum = (xs: number[], skip: number) => xs.reduce((a, x, i) => (i === skip ? a : a + x), 0);

/** The least a measured difference must be to say something to a player; smaller ones are true but no reason. */
const WORTH_SAYING = { award: 0.1, pieces: 0.3, rival: 0.05 } as const;

/** One pip more is no reason for a mistake; neither is a corner that hardly ever pays. */
const PIPS_MORE = 2;
const PIPS_CORNER = 5;

/** What the playouts measured, as one sentence; "" when nothing is big enough to call a reason. */
function measuredText(why: Why, n: Names): string {
  if (why.shift) {
    const { source, best, played } = why.shift;
    const award = source === 'longest_road' ? 'Longest Road' : source === 'largest_army' ? 'Largest Army' : null;
    if (award && best - played >= WORTH_SAYING.award) {
      return `After your move you finish with the ${award} ${pct(played)} of the time instead of ${pct(best)}.`;
    }
    if (!award && best - played >= WORTH_SAYING.pieces) {
      const what = source === 'victory_cards' ? 'victory point cards' : source;
      return `After your move you finish with fewer ${what}: ${played.toFixed(1)} on average instead of ${best.toFixed(1)}.`;
    }
  }
  if (why.rival && why.rival.played - why.rival.best >= WORTH_SAYING.rival) {
    const { seat, best, played } = why.rival;
    return `Your move helps ${name(n, seat)} most: ${name(n, seat)} wins ${pct(played)} of the time instead of ${pct(best)}.`;
  }
  return '';
}

/** Why the best move is better, in a sentence or two; null when there is nothing useful to say. */
export function whyText(r: MoveReview, n: Names): string | null {
  if (!r.why) return null;
  const text = reasonText(r, r.why, n) || measuredText(r.why, n);
  if (!text) return null;
  const who = n.players[r.seat]?.name ?? 'the player';
  return withPerson(who === 'You' ? text : toThirdPerson(text, who));
}

function reasonText(r: MoveReview, why: Why, n: Names): string {
  const seat = r.seat;
  switch (why.kind) {
    case 'wins_now': {
      const yours = why.played_now > 0 ? `your move only ${pct(why.played_now)}` : 'your move cannot';
      return why.best_now >= 0.995 ? 'It leads to a win this turn.' : `It leads to a win this turn ${pct(why.best_now)} of the time; ${yours}.`;
    }
    case 'robber': {
      const leader = why.leader;
      const own = why.played_blocks[seat] - why.best_blocks[seat];
      const lead = leader >= 0 ? why.best_blocks[leader] - why.played_blocks[leader] : 0;
      const others = sum(why.best_blocks, seat) - sum(why.played_blocks, seat);
      const parts: string[] = [];
      if (lead > 0) {
        parts.push(`It takes ${why.best_blocks[leader]} pips from ${name(n, leader)}, the leader; yours took ${why.played_blocks[leader]}.`);
      } else if (others > 0) {
        parts.push(`It blocks ${sum(why.best_blocks, seat)} pips of your opponents; yours blocked ${sum(why.played_blocks, seat)}.`);
      }
      if (own > 0) parts.push(`Your hex also blocked ${why.played_blocks[seat]} pips of your own.`);
      // By pips the move played was as good or better: then the pips are no reason.
      return parts.join(' ');
    }
    case 'victim': {
      const b = why.best_victim;
      const p = why.played_victim;
      // Only a player further ahead, or with more to steal, is a reason these numbers show.
      const leads = why.points[b] > why.points[p] || (why.points[b] === why.points[p] && why.cards[b] > why.cards[p]);
      if (!leads) return '';
      return `${name(n, b)} has ${why.points[b]} points and ${why.cards[b]} cards; ${name(n, p)} has ${why.points[p]} points and ${why.cards[p]} cards.`;
    }
    case 'longest_road':
      return 'It takes the Longest Road: 2 points.';
    case 'largest_army':
      return 'It takes the Largest Army: 2 points.';
    case 'points':
      return `It scores now: ${why.best_points} points instead of ${why.played_points}.`;
    case 'production': {
      if (why.pips - why.played_pips < PIPS_MORE) return '';
      const yours = why.played_pips > 0 ? `, against ${why.played_pips} for yours` : '';
      return why.city
        ? `It doubles ${all(why.numbers)}: ${why.pips} more pips${yours}.`
        : `It collects on ${all(why.numbers)}: ${why.pips} pips${yours}.`;
    }
    case 'port':
      return why.port === '3:1'
        ? 'It takes a 3:1 port, your first: any 3 of a kind for 1 card.'
        : `It takes the 2:1 ${why.port} port: 2 ${why.port} for any 1 card.`;
    case 'enables':
      return `It gets you the cards for ${list(why.builds.map(article))}; your move does not.`;
    case 'road_spot':
      if (why.pips < PIPS_CORNER) return '';
      return `It leads to a corner to settle on, ${why.numbers.join('·')} (${why.pips} pips). Yours leads to none.`;
    case 'road_length': {
      const held = why.holder >= 0 && why.holder !== seat;
      if (why.holder === seat || why.best_length + 1 !== (held ? why.holder_length + 1 : 5)) return '';
      return `It makes your road ${why.best_length} long, one short of ${held ? `taking the Longest Road from ${name(n, why.holder)}` : 'the Longest Road'}.`;
    }
    case 'ended_turn':
      return 'You ended the turn with the cards for it in hand.';
    case 'dev_card': {
      // Three knights take the army first, then one more than its holder has.
      const needed = why.holder >= 0 ? why.holder_knights + 1 : 3;
      if (why.holder !== seat && why.my_knights + 1 === needed && why.knights > 0) {
        return `One more knight takes the Largest Army, and ${why.knights} of the ${why.unseen} cards you had not seen were knights.`;
      }
      return 4 * why.points >= why.unseen ? `${why.points} of the ${why.unseen} cards you had not seen were victory points.` : '';
    }
    case 'discard':
      return `It keeps the cards for ${list(why.keeps.map(article))}; yours gives them up.`;
    case 'trade': {
      const who = `${name(n, why.proposer)} (${why.points} ${why.points === 1 ? 'point' : 'points'})`;
      if (why.accepted) return why.breaks.length > 0 ? `The trade gave away the cards you had for ${list(why.breaks.map(article))}, to ${who}.` : '';
      return why.builds.length > 0 ? `The trade with ${who} would have paid for ${list(why.builds.map(article))}.` : '';
    }
    case 'later':
      return '';
  }
}
