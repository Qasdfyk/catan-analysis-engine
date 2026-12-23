// Words for the move review: a move as a short phrase ("a city on 6·8·5"),
// "pips" being the dots under a number (how many of 36 rolls give it),
// and "why" from the facts the engine found (explain() in review.hpp).
//
// The engine picks the reason; this file only says it. Each template states
// what the two moves do, never more: the grade itself comes from the
// playouts, and a template must not claim what they did not measure.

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
    .replace(/\b[Yy]ou (end|have|hold)\b/g, (_, verb: string) => `${who} ${verb === 'have' ? 'has' : `${verb}s`}`)
    .replace(/\b[Yy]ou\b/g, who)
    .replace(/\byours\b/g, 'theirs')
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

/** A move as a phrase that fits "Best: …" and "You played …". */
export const actionText = (a: ActionJson, n: Names): string => withPerson(phrase(a, n)).replace(/^You/, 'you');

function phrase(a: ActionJson, n: Names): string {
  const t = a.target ?? -1;
  switch (a.kind) {
    case 'build_settlement':
      return `a settlement on ${cornerText(n, t)}`;
    case 'upgrade_city':
      return `a city on ${cornerText(n, t)}`;
    case 'build_road': {
      const ends = n.topo.edges[t]?.nodes;
      return ends ? `a road ${cornerText(n, ends[0])} – ${cornerText(n, ends[1])}` : 'a road';
    }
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
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
const article = (x: string) => (x === 'city' || x === 'settlement' || x === 'road' || x === 'development card' ? `a ${x}` : x);
const sum = (xs: number[], skip: number) => xs.reduce((a, x, i) => (i === skip ? a : a + x), 0);

/** What the playouts measured, as one sentence; "" when no one thing stands out. */
function measuredText(why: Why, n: Names): string {
  const parts: string[] = [];
  if (why.shift) {
    const { source, best, played } = why.shift;
    if (source === 'longest_road' || source === 'largest_army') {
      const award = source === 'longest_road' ? 'Longest Road' : 'Largest Army';
      parts.push(`You end up with the ${award} in ${pct(played)} of the playouts instead of ${pct(best)}`);
    } else {
      const what = { settlements: 'settlements', cities: 'cities', victory_cards: 'victory point cards' }[source];
      parts.push(`You end up with ${played.toFixed(1)} ${what} on average instead of ${best.toFixed(1)}`);
    }
  }
  if (why.rival && (!why.shift || why.kind === 'later')) {
    const { seat, best, played } = why.rival;
    const wins = `${name(n, seat)} wins ${pct(played)}`;
    parts.push(parts.length > 0 ? `and ${wins} of the playouts instead of ${pct(best)}` : `${capital(wins)} of the playouts instead of ${pct(best)}`);
  }
  return parts.length > 0 ? `${parts.join(', ')}.` : '';
}

/** One to three sentences: why the best move is better. Null for best and good. */
export function whyText(r: MoveReview, n: Names): string | null {
  if (!r.why) return null;
  const said = reasonText(r, r.why, n);
  const measured = measuredText(r.why, n);
  const text = [said, measured].filter(Boolean).join(' ') || 'No single reason stands out: it adds up as the game goes on.';
  const who = n.players[r.seat]?.name ?? 'the player';
  return withPerson(who === 'You' ? text : toThirdPerson(text, who));
}

function reasonText(r: MoveReview, why: Why, n: Names): string {
  const best = phrase(r.best, n);
  const seat = r.seat;
  switch (why.kind) {
    case 'wins_now':
      return why.played_now > 0
        ? `${capital(best)} wins the game this turn in ${pct(why.best_now)} of the playouts; your move, in ${pct(why.played_now)}.`
        : `${capital(best)} wins the game this turn in ${pct(why.best_now)} of the playouts; your move cannot win it this turn.`;
    case 'robber': {
      const leader = why.leader;
      const own = why.played_blocks[seat] - why.best_blocks[seat];
      const lead = leader >= 0 ? why.best_blocks[leader] - why.played_blocks[leader] : 0;
      const others = sum(why.best_blocks, seat) - sum(why.played_blocks, seat);
      const parts: string[] = [];
      if (lead > 0) {
        parts.push(
          `${capital(best)} takes ${why.best_blocks[leader]} pips from ${name(n, leader)}, the leader; yours took ${why.played_blocks[leader]}.`,
        );
      } else if (others > 0) {
        parts.push(`${capital(best)} blocks ${sum(why.best_blocks, seat)} pips of your opponents; yours blocked ${sum(why.played_blocks, seat)}.`);
      }
      if (own > 0) parts.push(`Your hex also blocked ${why.played_blocks[seat]} pips of your own.`);
      if (parts.length > 0) return parts.join(' ');
      // By pips the move played was as good or better: say so, and that the
      // playouts see something else (whom it lets you rob, where it goes next).
      return `By pips your hex was no worse: it blocked ${sum(why.played_blocks, seat)} of your opponents' pips, ${hexText(n, why.best_hex)} would block ${sum(why.best_blocks, seat)}. The playouts favour ${hexText(n, why.best_hex)} for what comes after: whom you can rob, and where the robber goes next.`;
    }
    case 'victim': {
      const b = why.best_victim;
      const p = why.played_victim;
      return `${name(n, b)} has ${why.points[b]} points and ${why.cards[b]} cards; ${name(n, p)} has ${why.points[p]} points and ${why.cards[p]} cards.`;
    }
    case 'longest_road':
      return `${capital(best)} takes the Longest Road: 2 points.`;
    case 'largest_army':
      return `${capital(best)} takes the Largest Army: 2 points.`;
    case 'points':
      return `${capital(best)} scores now: ${why.best_points} points instead of ${why.played_points}.`;
    case 'production':
      return why.city
        ? `A city there doubles ${why.numbers.join(', ')}: ${why.pips} more pips${why.played_pips > 0 ? `, against ${why.played_pips} for yours` : ''}.`
        : `A settlement there collects on ${why.numbers.join(', ')}: ${why.pips} pips${why.played_pips > 0 ? `, against ${why.played_pips} for yours` : ''}.`;
    case 'port':
      return why.port === '3:1'
        ? `${capital(best)} sits on a 3:1 port, which you did not have: any 3 cards for 1.`
        : `${capital(best)} sits on the 2:1 ${why.port} port, which you did not have: 2 ${why.port} for any 1 card.`;
    case 'enables':
      return `After ${best} you can pay for ${list(why.builds.map(article))}; after your move you cannot.`;
    case 'road_spot':
      return `${capital(best)} reaches a corner to settle on, ${why.numbers.join('·')} (${why.pips} pips); yours reaches none.`;
    case 'road_length': {
      const holder = why.holder >= 0 && why.holder !== seat ? `; ${name(n, why.holder)} holds the Longest Road with ${why.holder_length}` : '';
      return `${capital(best)} makes your road ${why.best_length} long, yours ${why.played_length}${holder}.`;
    }
    case 'ended_turn':
      return `You ended the turn with the cards for ${best}.`;
    case 'dev_card': {
      const army =
        why.holder === seat
          ? 'you hold the Largest Army'
          : why.holder >= 0
          ? `${name(n, why.holder)} holds the Largest Army with ${why.holder_knights} knights, you have played ${why.my_knights}`
          : `nobody holds the Largest Army yet (3 knights), you have played ${why.my_knights}`;
      return `Of the ${why.unseen} development cards you had not seen, ${why.points} are victory points and ${why.knights} knights; ${army}.`;
    }
    case 'discard':
      return `${capital(best)} keeps the cards for ${list(why.keeps.map(article))}; yours gives them up.`;
    case 'trade': {
      const who = `${name(n, why.proposer)} (${why.points} ${why.points === 1 ? 'point' : 'points'})`;
      if (why.accepted) {
        return why.breaks.length > 0
          ? `The trade gave away the cards you had for ${list(why.breaks.map(article))}, to ${who}.`
          : `The trade gave ${who} what they asked for, and your chance to win was better without it.`;
      }
      return why.builds.length > 0
        ? `The trade with ${who} would have paid for ${list(why.builds.map(article))}.`
        : `The trade with ${who} was worth more to you than your cards.`;
    }
    case 'later':
      return '';
  }
}
