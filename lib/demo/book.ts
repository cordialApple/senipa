import { nextUniform } from './prices';

/**
 * Simulated order flow for one contract, quoted on the YES side in whole cents.
 *
 * Each tick, informed traders take every resting quote that the new fair value has
 * made stale, smaller traders take the best quote on either side, and a market
 * maker refills the book around fair value. Price moves are therefore made of
 * trades. Fair value itself is unpredictable, so the tape carries no forecast.
 */

export type Taker = 'BUY' | 'SELL';

export interface Level {
  /** Cents, 1 to 99. */
  price: number;
  /** Whole contracts. */
  size: number;
}

export interface Print {
  id: number;
  tick: number;
  taker: Taker;
  price: number;
  size: number;
  /** True for the session's own orders. */
  own: boolean;
}

export interface Book {
  /** Best first: bids descend, asks ascend. */
  bids: Level[];
  asks: Level[];
  prints: Print[];
  nextPrint: number;
}

const DEPTH = 8;
const TAPE_LENGTH = 40;
/** Share of the gap to its target size that a level recovers each tick. */
const REFILL = 0.35;

/** Takes up to `quantity` from the book, best price first. */
export function sweep(levels: readonly Level[], quantity: number): { fills: Level[]; rest: Level[] } {
  const fills: Level[] = [];
  const rest: Level[] = [];
  let remaining = quantity;
  for (const level of levels) {
    const size = Math.min(level.size, remaining);
    if (size > 0) fills.push({ price: level.price, size });
    if (level.size > size) rest.push({ price: level.price, size: level.size - size });
    remaining -= size;
  }
  return { fills, rest };
}

export function take(book: Book, taker: Taker, quantity: number, tick: number, own: boolean): { book: Book; fills: Level[] } {
  const side = taker === 'BUY' ? 'asks' : 'bids';
  const { fills, rest } = sweep(book[side], quantity);
  const prints = fills.map((fill, i) => ({ id: book.nextPrint + i, tick, taker, own, ...fill })).reverse();
  return {
    fills,
    book: { ...book, [side]: rest, prints: [...prints, ...book.prints].slice(0, TAPE_LENGTH), nextPrint: book.nextPrint + fills.length },
  };
}

/** The maker's best bid and ask. The spread widens from 2 to about 4 cents into the release. */
function quotes(fair: number, progress: number): { bid: number; ask: number } {
  const half = 0.75 + progress ** 4;
  return { bid: Math.floor(fair * 100 - half), ask: Math.ceil(fair * 100 + half) };
}

function refill(levels: readonly Level[], best: number, direction: 1 | -1, progress: number, uniform: () => number): Level[] {
  const sizes = new Map(levels.map((l) => [l.price, l.size]));
  return Array.from({ length: DEPTH }, (_, i) => {
    // Draw for every level, so the random stream does not depend on the state of the book.
    const noise = 0.6 + 0.8 * uniform();
    const price = best + direction * i;
    const target = (250 + 150 * i) * (1 - 0.5 * progress) * noise;
    const size = sizes.get(price) ?? 0;
    return { price, size: Math.round(size + (target - size) * (size === 0 ? 0.7 : REFILL)) };
  }).filter((l) => l.price >= 1 && l.price <= 99 && l.size > 0);
}

/** Advances the book one tick toward a new fair value. `progress` runs from 0 at the open to 1 at the release. */
export function advanceBook(book: Book, fair: number, progress: number, tick: number, random: number): { book: Book; random: number } {
  let state = random;
  const uniform = () => {
    const [value, next] = nextUniform(state);
    state = next;
    return value;
  };
  const { bid, ask } = quotes(fair, progress);
  const total = (levels: Level[]) => levels.reduce((sum, l) => sum + l.size, 0);

  let next = take(book, 'BUY', total(book.asks.filter((l) => l.price < ask)), tick, false).book;
  next = take(next, 'SELL', total(next.bids.filter((l) => l.price > bid)), tick, false).book;
  next = {
    ...next,
    bids: refill(next.bids, bid, -1, progress, uniform),
    asks: refill(next.asks, ask, 1, progress, uniform),
  };
  for (let i = 0; i < 2; i++) {
    const [arrives, side, size] = [uniform() < 0.45, uniform() < 0.5, 10 + Math.floor(uniform() * 90)];
    if (arrives) next = take(next, side ? 'BUY' : 'SELL', size, tick, false).book;
  }
  return { book: next, random: state };
}

export function openBook(fair: number, random: number): { book: Book; random: number } {
  const opened = advanceBook({ bids: [], asks: [], prints: [], nextPrint: 1 }, fair, 0, 0, random);
  return { ...opened, book: { ...opened.book, prints: [] } };
}

/** Share of recent traded volume that bought, from 0 to 1. Null before the first trade. */
export function buyShare(prints: readonly Print[]): number | null {
  const volume = (taker?: Taker) => prints.reduce((sum, p) => sum + (taker && p.taker !== taker ? 0 : p.size), 0);
  return prints.length ? volume('BUY') / volume() : null;
}
