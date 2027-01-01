import { type Cents, formatContracts, formatScaled4, formatSignedUsd, formatUsd, PRICE_ONE, type Scaled4 } from '@/lib/trading/fixed';
import { breachesDrawdown, type Decision, evaluateOrder, type ExposureLimits, exposureLimits } from '@/lib/trading/risk';
import { pnl, type Position, type Side, type Valuation, valueAccount } from '@/lib/trading/valuation';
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
  price: Scaled4;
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
  type: 'ORDER_ACCEPTED' | 'ORDER_REJECTED' | 'POSITION_CLOSED' | 'MARKET_SETTLED' | 'ACCOUNT_HALTED';
  market: string | null;
  detail: string;
}

export type Result = 'TARGET_MET' | 'TARGET_MISSED' | 'HALTED';

export interface DemoState {
  tick: number;
  random: number;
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

export function startSession(seed: number): DemoState {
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
      return { id: release.id, title: release.title, name: release.name, releaseTick, price, history: [Number(price) / 10_000], walk, result: null };
    }),
    positions: [],
    events: [],
    nextId: 1,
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
    state.positions.map((p) => ({ ...p, mark: marketOf(state, p.marketId).price })),
  );

export const limitsOf = (valuation: Valuation): ExposureLimits => exposureLimits(valuation, LIMITS);

export function checkOrder(state: DemoState, marketId: string, side: Side, quantity: Scaled4): Decision {
  const market = marketOf(state, marketId);
  const valuation = valueSession(state);
  return evaluateOrder({
    halted: state.halted,
    market: { id: market.id, active: !market.result, expiresAt: new Date(market.releaseTick), price: market.price },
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
  let random = state.random;
  const markets = state.markets.map((market) => {
    if (market.result) return market;
    const [normal, next] = nextNormal(random);
    random = next;
    const walk = stepWalk(market.walk, normal);
    const price = quote(walk);
    return { ...market, walk, price, history: [...market.history, Number(price) / 10_000] };
  });
  let next: DemoState = { ...state, tick: state.tick + 1, random, markets };
  for (const market of next.markets) {
    if (!market.result && market.releaseTick === next.tick) next = settle(next, market);
  }
  return revalue(next);
}

function order(state: DemoState, marketId: string, side: Side, quantity: Scaled4): DemoState {
  if (quantity <= 0n) return state;
  const market = marketOf(state, marketId);
  const decision = checkOrder(state, marketId, side, quantity);
  const text = `${side} ${formatContracts(quantity)} at ${formatScaled4(market.price).slice(0, 4)}`;
  if (!decision.accepted) {
    return log({ ...state, rejections: state.rejections + 1 }, 'ORDER_REJECTED', market.title, `${text}. ${decision.reason}`);
  }
  const booked: DemoState = {
    ...state,
    orders: state.orders + 1,
    nextId: state.nextId + 1,
    positions: [...state.positions, { id: state.nextId, marketId, side, entryPrice: market.price, quantity }],
  };
  return revalue(log(booked, 'ORDER_ACCEPTED', market.title, `${text}, max loss ${formatUsd(decision.exposure)}.`));
}

function close(state: DemoState, positionId: number): DemoState {
  const position = state.positions.find((p) => p.id === positionId);
  if (!position) return state;
  const market = marketOf(state, position.marketId);
  const realized = pnl(position.side, position.entryPrice, market.price, position.quantity);
  return revalue(
    log(
      { ...state, cash: state.cash + realized, positions: state.positions.filter((p) => p.id !== positionId) },
      'POSITION_CLOSED',
      market.title,
      `${position.side} ${formatContracts(position.quantity)} at ${formatScaled4(market.price).slice(0, 4)}. Realized P&L ${formatSignedUsd(realized)}.`,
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
