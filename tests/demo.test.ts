import { describe, expect, it } from 'vitest';
import { advanceBook, type Book, openBook, sweep } from '@/lib/demo/book';
import { normalCdf, normalQuantile } from '@/lib/demo/prices';
import { type DemoState, demoReducer, exitPrice, previewFill, startSession, STARTING_CASH, TOTAL_TICKS, valueSession } from '@/lib/demo/session';
import { parseScaled4 } from '@/lib/trading/fixed';

const tick = (state: DemoState, count = 1) => {
  for (let i = 0; i < count; i++) state = demoReducer(state, { type: 'tick' });
  return state;
};
const buy = (state: DemoState, marketId: string, side: 'YES' | 'NO', quantity: string) =>
  demoReducer(state, { type: 'order', marketId, side, quantity: parseScaled4(quantity) });

describe('price model', () => {
  it('inverts the normal distribution', () => {
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    for (const p of [0.05, 0.44, 0.9]) expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 6);
  });

  it('settles YES as often as the price implies, at the open and just before release', () => {
    const opening = { cpi: 0.44, payrolls: 0.55, fomc: 0.62 };
    const yes = { cpi: 0, payrolls: 0, fomc: 0 };
    const late: Array<{ price: number; yes: number }> = [];
    const sessions = 1500;
    for (let seed = 0; seed < sessions; seed++) {
      for (const market of tick(startSession(seed * 7919), TOTAL_TICKS).markets) {
        const settledYes = market.result!.outcome === 'YES' ? 1 : 0;
        yes[market.id as keyof typeof yes] += settledYes;
        late.push({ price: market.history[market.history.length - 2], yes: settledYes });
      }
    }
    for (const id of ['cpi', 'payrolls', 'fomc'] as const) expect(Math.abs(yes[id] / sessions - opening[id])).toBeLessThan(0.04);
    for (let low = 0; low < 1; low += 0.2) {
      const bucket = late.filter((m) => m.price >= low && m.price < low + 0.2);
      const mean = (key: 'price' | 'yes') => bucket.reduce((sum, m) => sum + m[key], 0) / bucket.length;
      expect(Math.abs(mean('yes') - mean('price'))).toBeLessThan(0.04);
    }
  }, 60_000);

  it('moves more as the release approaches', () => {
    const change = { early: 0, late: 0 };
    for (let seed = 0; seed < 300; seed++) {
      const { history } = tick(startSession(seed * 104_729), 59).markets[0];
      change.early += Math.abs(history[20] - history[0]);
      change.late += Math.abs(history[59] - history[39]);
    }
    expect(change.late).toBeGreaterThan(change.early);
  });
});

describe('order flow', () => {
  it('sweeps best price first and reports what is left', () => {
    const asks = [{ price: 50, size: 100 }, { price: 51, size: 200 }];
    expect(sweep(asks, 150)).toEqual({ fills: [{ price: 50, size: 100 }, { price: 51, size: 50 }], rest: [{ price: 51, size: 150 }] });
    expect(sweep(asks, 900).fills).toEqual(asks);
  });

  it('moves price by trading through stale quotes', () => {
    const { book, random } = openBook(0.5, 1);
    const stale = book.asks.filter((l) => l.price < 56);
    const next = advanceBook(book, 0.55, 0, 1, random).book;
    const bought = next.prints.filter((p) => p.taker === 'BUY');
    for (const level of stale) expect(bought).toContainEqual(expect.objectContaining(level));
    expect(next.asks[0].price).toBeGreaterThanOrEqual(56);
  });

  it('keeps a valid book around fair value throughout', () => {
    for (let seed = 1; seed <= 100; seed++) {
      let state = startSession(seed);
      for (let i = 0; i < TOTAL_TICKS; i++) {
        state = tick(state);
        for (const m of state.markets.filter((x) => !x.result)) {
          const [bid, ask] = [m.book.bids[0]?.price ?? 0, m.book.asks[0]?.price ?? 100];
          expect(bid).toBeLessThan(ask);
          expect(bid).toBeLessThanOrEqual(Number(m.price) / 100);
          expect(ask).toBeGreaterThanOrEqual(Number(m.price) / 100);
          for (const side of [m.book.bids, m.book.asks]) expect(side.every((l) => l.size > 0 && l.price >= 1 && l.price <= 99)).toBe(true);
        }
      }
    }
  });

  it('charges the spread, and more for size', () => {
    const state = startSession(1);
    const [market] = state.markets;
    const small = previewFill(market, 'YES', parseScaled4('10')).price;
    expect(previewFill(market, 'YES', parseScaled4('2000')).price).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(exitPrice(market, 'YES'));
    expect(valueSession(buy(state, 'cpi', 'YES', '10')).unrealizedPnl).toBeLessThan(0n);
  });

  it('fills what the book holds and cancels the rest', () => {
    const thin = startSession(1);
    const book: Book = { ...thin.markets[0].book, asks: [{ price: 45, size: 300 }] };
    const state = buy({ ...thin, markets: [{ ...thin.markets[0], book }, ...thin.markets.slice(1)] }, 'cpi', 'YES', '500');
    expect(state.positions[0].quantity).toBe(parseScaled4('300'));
    expect(state.events[0].detail).toContain('300 of 500');
    expect(state.markets[0].book.asks).toEqual([]);
  });

  it('gives no edge to buying after buyers dominate', () => {
    let [total, count] = [0, 0];
    for (let seed = 1; seed <= 2000; seed++) {
      const [market] = tick(startSession(seed * 31), 40).markets;
      const bought = market.book.prints.reduce((sum, p) => sum + (p.taker === 'BUY' ? p.size : -p.size), 0);
      if (bought < 500) continue;
      const settled = tick(startSession(seed * 31), 60).markets[0].result!.outcome === 'YES' ? 1 : 0;
      total += settled - Number(market.price) / 10_000;
      count++;
    }
    expect(count).toBeGreaterThan(200);
    expect(Math.abs(total / count)).toBeLessThan(0.05);
  }, 60_000);

  it('keeps prices and outcomes independent of trading', () => {
    const idle = tick(startSession(9), TOTAL_TICKS);
    const traded = tick(buy(startSession(9), 'cpi', 'NO', '300'), TOTAL_TICKS);
    expect(traded.markets.map((m) => [m.history, m.result!.outcome])).toEqual(idle.markets.map((m) => [m.history, m.result!.outcome]));
  });
});

describe('session', () => {
  it('replays exactly from a seed', () => {
    const play = () => tick(buy(tick(startSession(5), 10), 'cpi', 'YES', '500'), TOTAL_TICKS);
    expect(play()).toEqual(play());
  });

  it('settles each market on schedule and prints on the settled side', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const state = tick(startSession(seed), TOTAL_TICKS);
      expect(state.result).toBe('TARGET_MISSED');
      const [cpi, payrolls] = state.markets.map((m) => m.result!);
      expect(parseFloat(cpi.print.slice(4)) > 3).toBe(cpi.outcome === 'YES');
      expect(parseInt(payrolls.print.slice(9), 10) > 150).toBe(payrolls.outcome === 'YES');
    }
  });

  it('records a rejected order without booking it', () => {
    const state = buy(startSession(1), 'cpi', 'YES', '9000');
    expect(state).toMatchObject({ rejections: 1, orders: 0, positions: [] });
    expect(state.events[0].detail).toContain('exceeds the $2,000.00 limit');
  });

  it('rejects orders once a market has settled', () => {
    const state = buy(tick(startSession(1), 60), 'cpi', 'YES', '10');
    expect(state.events[0]).toMatchObject({ type: 'ORDER_REJECTED' });
  });

  it('halts on drawdown, blocks orders and ends once positions are closed', () => {
    let halted: DemoState | undefined;
    for (let seed = 1; !halted && seed < 200; seed++) {
      const state = tick(buy(startSession(seed), 'fomc', 'YES', '2600'), 50);
      if (state.halted && state.positions.length) halted = state;
    }
    expect(halted).toBeDefined();
    const blocked = buy(halted!, 'payrolls', 'YES', '1');
    expect(blocked.events[0].detail).toContain('Account halted');
    expect(demoReducer(blocked, { type: 'close', positionId: halted!.positions[0].id }).result).toBe('HALTED');
  });

  it('keeps cash equal to realized results and never below zero', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let state = startSession(seed);
      for (const id of ['cpi', 'payrolls', 'fomc']) state = buy(state, id, seed % 2 ? 'YES' : 'NO', '2500');
      state = tick(state, TOTAL_TICKS);
      const settled = state.markets.reduce((sum, m) => sum + (m.result?.pnl ?? 0n), 0n);
      if (state.markets.every((m) => m.result)) expect(state.cash).toBe(STARTING_CASH + settled);
      expect(state.cash).toBeGreaterThanOrEqual(0n);
      expect(valueSession(state).grossExposure >= 0n).toBe(true);
    }
  });

  it('does not end early while a position is open', () => {
    const open = buy(startSession(1), 'cpi', 'YES', '10');
    expect(demoReducer(open, { type: 'finish' }).result).toBeNull();
    expect(demoReducer(startSession(1), { type: 'finish' }).result).toBe('TARGET_MISSED');
  });
});
