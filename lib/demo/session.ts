import { type Cents, formatContracts, formatScaled4, formatSignedUsd, formatUsd, PRICE_ONE, type Scaled4 } from '@/lib/trading/fixed';
import { breachesDrawdown, type Decision, evaluateOrder, type ExposureLimits, exposureLimits } from '@/lib/trading/risk';
import { pnl, type Position, type Side, type Valuation, valueAccount } from '@/lib/trading/valuation';
import { advanceBook, type Book, type Level, openBook, sweep, take, type Taker } from './book';
import { nextNormal, releaseWalk, startWalk, stepWalk, type Walk, walkPrice } from './prices';

/**
 * A short trading session that runs in the browser. Orders, valuation and limits
 * use the same functions as the server. Every transition is pure, so a seed and a
 * list of actions always produce the same session.
 */

export const TICK_MS = 500;
export const STARTING_CASH: Cents = 1_000_000n;
export const TARGET: Cents = 50_000n;
export const DRAWDOWN_LIMIT: Cents = 50_000n;
const LIMITS = { marketLimitBps: 2000n, grossLimitBps: 5000n };
const TICKS_PER_RELEASE = 60;

interface Release {
  id: string;
  title: string;
  name: string;
  openingPrice: number;
  /** Text of the release, given the final value of the walk. */
  print: (value: number) => string;
}

/** A rounded statistic that always falls on the side of the threshold that settled. */
function statistic(value: number, threshold: number, scale: number, decimals: number): number {
  const unit = 10 ** -decimals;
  const rounded = Number((threshold + value * scale).toFixed(decimals));
  return value > 0 ? Math.max(rounded, threshold + unit) : Math.min(rounded, threshold);
}

const RELEASES: readonly Release[] = [
  {
    id: 'cpi',
    title: 'CPI Above 3.0% YoY',
    name: 'CPI',
    openingPrice: 0.44,
    print: (v) => `CPI ${statistic(v, 3, 0.3, 1).toFixed(1)}% YoY`,
  },
  {
    id: 'payrolls',
    title: 'Nonfarm Payrolls Above 150K',
    name: 'Payrolls',
    openingPrice: 0.55,
    print: (v) => `Payrolls ${statistic(v, 150, 60, 0)}K`,
  },
  {
    id: 'fomc',
    title: 'FOMC Lowers Target Range',
    name: 'FOMC',
    openingPrice: 0.62,
    print: (v) => (v > 0 ? 'Target Range Lowered 25 bp' : 'Target Range Unchanged'),
  },
];

export const TOTAL_TICKS = RELEASES.length * TICKS_PER_RELEASE;

export interface DemoMarket {
  id: string;
  title: string;
  name: string;
  releaseTick: number;
  /** Fair value, rounded to a cent. */
  price: Scaled4;
  book: Book;
  history: number[];
  walk: Walk;
  result: { outcome: Side; print: string; pnl: Cents | null } | null;
}

export interface DemoPosition extends Omit<Position, 'mark'> {
  id: number;
}

export interface DemoEvent {
  id: number;
  tick: number;
  type: 'ORDER_FILLED' | 'ORDER_REJECTED' | 'POSITION_CLOSED' | 'MARKET_SETTLED' | 'ACCOUNT_HALTED';
  market: string | null;
  detail: string;
}

export type Result = 'TARGET_MET' | 'TARGET_MISSED' | 'HALTED';

export interface DemoState {
  tick: number;
  /** Drives prices and outcomes. */
  random: number;
  /** Drives order flow. Kept apart so trading never changes prices or outcomes for a seed. */
  flowRandom: number;
  cash: Cents;
  highWaterMark: Cents;
  halted: boolean;
  markets: DemoMarket[];
  positions: DemoPosition[];
  events: DemoEvent[];
  nextId: number;
  orders: number;
  rejections: number;
  worstDrawdown: Cents;
  /** Highest gross exposure as a share of its limit, in basis points. */
  peakUsageBps: bigint;
  result: Result | null;
}

export type DemoAction =
  | { type: 'tick' }
  | { type: 'order'; marketId: string; side: Side; quantity: Scaled4 }
  | { type: 'close'; positionId: number }
  | { type: 'finish' }
  | { type: 'restart'; seed: number };

/** Prices quote in whole cents and never reach 0 or 1 before settlement. */
const quote = (walk: Walk): Scaled4 => BigInt(Math.min(99, Math.max(1, Math.round(walkPrice(walk) * 100)))) * 100n;

const CENT = PRICE_ONE / 100n;

/** The book side an order takes. NO is a sale of the YES contract. */
const takerFor = (side: Side): Taker => (side === 'YES' ? 'BUY' : 'SELL');

export interface Fill {
  /** Average YES-side price, rounded against the taker. */
  price: Scaled4;
  filled: Scaled4;
}

function averageFill(fills: readonly Level[], taker: Taker): Fill {
  const contracts = fills.reduce((sum, f) => sum + BigInt(f.size), 0n);
  if (contracts === 0n) return { price: taker === 'BUY' ? PRICE_ONE : 0n, filled: 0n };
  const cost = fills.reduce((sum, f) => sum + BigInt(f.size) * BigInt(f.price) * CENT, 0n);
  return { price: taker === 'BUY' ? (cost + contracts - 1n) / contracts : cost / contracts, filled: contracts * PRICE_ONE };
}

const wholeContracts = (quantity: Scaled4): number => Number(quantity / PRICE_ONE);

/** What an order would fill at now, without placing it. */
export function previewFill(market: DemoMarket, side: Side, quantity: Scaled4): Fill {
  const taker = takerFor(side);
  return averageFill(sweep(taker === 'BUY' ? market.book.asks : market.book.bids, wholeContracts(quantity)).fills, taker);
}

/** Positions are marked at the price they could be closed at: the bid for YES, the ask for NO. */
export function exitPrice(market: DemoMarket, side: Side): Scaled4 {
  if (market.result) return market.price;
  const best = side === 'YES' ? market.book.bids[0] : market.book.asks[0];
  return best ? BigInt(best.price) * CENT : side === 'YES' ? 0n : PRICE_ONE;
}

export function startSession(seed: number): DemoState {
  let flowRandom = seed ^ 0x5bd1e995;
  return {
    tick: 0,
    random: seed | 0,
    cash: STARTING_CASH,
    highWaterMark: STARTING_CASH,
    halted: false,
    markets: RELEASES.map((release, i) => {
      const releaseTick = (i + 1) * TICKS_PER_RELEASE;
      const walk = startWalk(release.openingPrice, releaseTick);
      const price = quote(walk);
      const opened = openBook(walkPrice(walk), flowRandom);
      flowRandom = opened.random;
      return { id: release.id, title: release.title, name: release.name, releaseTick, price, book: opened.book, history: [Number(price) / 10_000], walk, result: null };
    }),
    positions: [],
    events: [],
    nextId: 1,
    flowRandom,
    orders: 0,
    rejections: 0,
    worstDrawdown: 0n,
    peakUsageBps: 0n,
    result: null,
  };
}

const marketOf = (state: DemoState, id: string): DemoMarket => state.markets.find((m) => m.id === id)!;

export const valueSession = (state: DemoState): Valuation =>
  valueAccount(
    state,
    state.positions.map((p) => ({ ...p, mark: exitPrice(marketOf(state, p.marketId), p.side) })),
  );

export const limitsOf = (valuation: Valuation): ExposureLimits => exposureLimits(valuation, LIMITS);

export function checkOrder(state: DemoState, marketId: string, side: Side, quantity: Scaled4): Decision {
  const market = marketOf(state, marketId);
  const valuation = valueSession(state);
  return evaluateOrder({
    halted: state.halted,
    market: { id: market.id, active: !market.result, expiresAt: new Date(market.releaseTick), price: previewFill(market, side, quantity).price },
    order: { side, quantity },
    valuation,
    limits: limitsOf(valuation),
    now: new Date(state.tick),
  });
}

function log(state: DemoState, type: DemoEvent['type'], market: string | null, detail: string): DemoState {
  return { ...state, nextId: state.nextId + 1, events: [{ id: state.nextId, tick: state.tick, type, market, detail }, ...state.events] };
}

/** Marks to market, records session extremes, halts on a breach and ends the session when nothing is left to do. */
function revalue(state: DemoState): DemoState {
  const v = valueSession(state);
  const limit = limitsOf(v).gross;
  const usage = limit > 0n ? (v.grossExposure * 10_000n) / limit : 0n;
  let next: DemoState = {
    ...state,
    highWaterMark: v.highWaterMark,
    worstDrawdown: v.drawdown > state.worstDrawdown ? v.drawdown : state.worstDrawdown,
    peakUsageBps: usage > state.peakUsageBps ? usage : state.peakUsageBps,
  };
  if (!next.halted && breachesDrawdown(v.drawdown, DRAWDOWN_LIMIT)) {
    next = log({ ...next, halted: true }, 'ACCOUNT_HALTED', null, `Drawdown of ${formatUsd(v.drawdown)} reached the ${formatUsd(DRAWDOWN_LIMIT)} limit.`);
  }
  const flat = next.positions.length === 0;
  return flat && (next.halted || next.markets.every((m) => m.result)) ? finish(next) : next;
}

const finish = (state: DemoState): DemoState => ({
  ...state,
  result: state.halted ? 'HALTED' : state.cash - STARTING_CASH >= TARGET ? 'TARGET_MET' : 'TARGET_MISSED',
});

function settle(state: DemoState, market: DemoMarket): DemoState {
  const [normal, random] = nextNormal(state.random);
  const value = releaseWalk(market.walk, normal);
  const outcome: Side = value > 0 ? 'YES' : 'NO';
  const exit = outcome === 'YES' ? PRICE_ONE : 0n;
  const held = state.positions.filter((p) => p.marketId === market.id);
  const realized = held.reduce((sum, p) => sum + pnl(p.side, p.entryPrice, exit, p.quantity), 0n);
  const print = RELEASES.find((r) => r.id === market.id)!.print(value);

  const settled: DemoMarket = {
    ...market,
    price: exit,
    book: { ...market.book, bids: [], asks: [] },
    history: [...market.history, Number(exit) / 10_000],
    result: { outcome, print, pnl: held.length ? realized : null },
  };
  return log(
    {
      ...state,
      random,
      cash: state.cash + realized,
      positions: state.positions.filter((p) => p.marketId !== market.id),
      markets: state.markets.map((m) => (m.id === market.id ? settled : m)),
    },
    'MARKET_SETTLED',
    market.title,
    `${print}. Settled ${outcome}.${held.length ? ` Realized P&L ${formatSignedUsd(realized)}.` : ''}`,
  );
}

function tick(state: DemoState): DemoState {
  let { random, flowRandom } = state;
  const now = state.tick + 1;
  const markets = state.markets.map((market) => {
    if (market.result) return market;
    const [normal, next] = nextNormal(random);
    random = next;
    const walk = stepWalk(market.walk, normal);
    const price = quote(walk);
    const flow = advanceBook(market.book, walkPrice(walk), now / market.releaseTick, now, flowRandom);
    flowRandom = flow.random;
    return { ...market, walk, price, book: flow.book, history: [...market.history, Number(price) / 10_000] };
  });
  let next: DemoState = { ...state, tick: now, random, flowRandom, markets };
  for (const market of next.markets) {
    if (!market.result && market.releaseTick === next.tick) next = settle(next, market);
  }
  return revalue(next);
}

const average = (price: Scaled4): string => formatScaled4(price).replace(/00$/, '');
const withBook = (state: DemoState, marketId: string, book: Book): DemoMarket[] =>
  state.markets.map((m) => (m.id === marketId ? { ...m, book } : m));

/** Immediate or cancel: fills what the book holds and drops the rest. */
function order(state: DemoState, marketId: string, side: Side, quantity: Scaled4): DemoState {
  const contracts = wholeContracts(quantity);
  if (contracts <= 0) return state;
  const market = marketOf(state, marketId);
  const decision = checkOrder(state, marketId, side, quantity);
  if (!decision.accepted) {
    return log({ ...state, rejections: state.rejections + 1 }, 'ORDER_REJECTED', market.title, `${side} ${contracts}. ${decision.reason}`);
  }
  const taker = takerFor(side);
  const { book, fills } = take(market.book, taker, contracts, state.tick, true);
  const { price, filled } = averageFill(fills, taker);
  const booked: DemoState = {
    ...state,
    orders: state.orders + 1,
    nextId: state.nextId + 1,
    markets: withBook(state, marketId, book),
    positions: [...state.positions, { id: state.nextId, marketId, side, entryPrice: price, quantity: filled }],
  };
  const size = filled < quantity ? `${formatContracts(filled)} of ${contracts}` : `${contracts}`;
  return revalue(log(booked, 'ORDER_FILLED', market.title, `${side} ${size} at average YES price ${average(price)}.`));
}

function close(state: DemoState, positionId: number): DemoState {
  const position = state.positions.find((p) => p.id === positionId);
  if (!position) return state;
  const market = marketOf(state, position.marketId);
  const taker = position.side === 'YES' ? 'SELL' : 'BUY';
  const { book, fills } = take(market.book, taker, wholeContracts(position.quantity), state.tick, true);
  const { price, filled } = averageFill(fills, taker);
  if (filled === 0n) return log(state, 'ORDER_REJECTED', market.title, 'No liquidity to close.');

  const realized = pnl(position.side, position.entryPrice, price, filled);
  const left = position.quantity - filled;
  return revalue(
    log(
      {
        ...state,
        cash: state.cash + realized,
        markets: withBook(state, market.id, book),
        positions: state.positions.flatMap((p) => (p.id !== positionId ? [p] : left > 0n ? [{ ...p, quantity: left }] : [])),
      },
      'POSITION_CLOSED',
      market.title,
      `${position.side} ${formatContracts(filled)} at average YES price ${average(price)}. Realized P&L ${formatSignedUsd(realized)}.`,
    ),
  );
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  if (action.type === 'restart') return startSession(action.seed);
  if (state.result) return state;
  switch (action.type) {
    case 'tick':
      return tick(state);
    case 'order':
      return order(state, action.marketId, action.side, action.quantity);
    case 'close':
      return close(state, action.positionId);
    case 'finish':
      return state.positions.length ? state : finish(state);
  }
}
