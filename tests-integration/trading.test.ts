/**
 * Runs the real route handlers against a real Postgres. Each test starts from
 * an empty database and builds its own fixtures.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GET as adminAccounts } from '@/app/api/admin/accounts/route';
import { POST as adminReset } from '@/app/api/admin/reset/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as signup } from '@/app/api/auth/signup/route';
import { POST as createMarketRoute } from '@/app/api/markets/create/route';
import { POST as mark } from '@/app/api/markets/mark/route';
import { GET as listMarkets } from '@/app/api/markets/route';
import { POST as settle } from '@/app/api/markets/settle/route';
import { POST as orders } from '@/app/api/orders/route';
import { POST as close } from '@/app/api/positions/close/route';
import { GET as risk } from '@/app/api/risk/route';
import { GET as trades } from '@/app/api/trades/route';
import type { RiskReport } from '@/lib/trading/report';
import { callRoute, closePool, createAdmin, createMarket, getAccount, rawQuery, resetDb, signupTrader } from './helpers';

type Failure = { error: string; code: string };

let admin: string;
let trader: { token: string; userId: string };

const order = (marketId: string, side: 'YES' | 'NO', quantity: number, token = trader.token) =>
  callRoute<{ id: string } & Failure>(orders, '/api/orders', { token, body: { market_id: marketId, side, quantity } });
const closeTrade = (id: string, token = trader.token) =>
  callRoute<{ realized_pnl: string } & Failure>(close, '/api/positions/close', { token, body: { trade_id: id } });
const setMark = (marketId: string, price: number) =>
  callRoute<Failure>(mark, '/api/markets/mark', { token: admin, body: { market_id: marketId, price } });
const settleAt = (marketId: string, outcome: 'YES' | 'NO') =>
  callRoute<{ trades_settled: number } & Failure>(settle, '/api/markets/settle', {
    token: admin,
    body: { market_id: marketId, outcome },
  });
const report = async (token = trader.token) =>
  (await callRoute<RiskReport & { events: Array<{ event_type: string; code: string | null; detail: string }> }>(risk, '/api/risk', { token }))
    .json;
const expire = (marketId: string) =>
  rawQuery(`update markets set expiration_date = now() - interval '1 minute' where id = $1`, [marketId]);

beforeEach(async () => {
  await resetDb();
  admin = (await createAdmin()).token;
  trader = await signupTrader('trader@example.com');
});
afterAll(closePool);

describe('access', () => {
  it('opens accounts at the configured balance and rejects duplicate emails', async () => {
    expect(await getAccount(trader.userId)).toMatchObject({ cash_balance: '10000.00', status: 'ACTIVE' });
    const again = await callRoute<Failure>(signup, '/api/auth/signup', {
      body: { email: 'trader@example.com', password: 'password123' },
    });
    expect(again).toMatchObject({ status: 409, json: { code: 'EMAIL_TAKEN' } });
  });

  it('authenticates and keeps admin routes closed to traders', async () => {
    const credentials = { email: 'trader@example.com', password: 'password123' };
    expect((await callRoute(login, '/api/auth/login', { body: credentials })).status).toBe(200);
    expect((await callRoute(login, '/api/auth/login', { body: { ...credentials, password: 'wrong' } })).status).toBe(401);
    expect((await callRoute(risk, '/api/risk')).status).toBe(401);
    expect((await callRoute(adminAccounts, '/api/admin/accounts', { token: trader.token })).status).toBe(403);
  });
});

describe('markets', () => {
  it('rejects bad input with one error shape', async () => {
    const body = { title: 'T', description: 'D', price: 0.5, category: 'RATES', expires_at: '2099-01-01T00:00:00Z' };
    for (const bad of [{ price: 1.5 }, { price: 0.12345 }, { category: 'SPORTS' }, { expires_at: '2020-01-01T00:00:00Z' }]) {
      const res = await callRoute<Failure>(createMarketRoute, '/api/markets/create', { token: admin, body: { ...body, ...bad } });
      expect(res).toMatchObject({ status: 400, json: { code: 'INVALID_INPUT' } });
    }
  });

  it('reports open interest by side', async () => {
    const market = await createMarket(admin);
    await order(market.id, 'YES', 100);
    await order(market.id, 'NO', 40);
    const res = await callRoute<Array<Record<string, unknown>>>(listMarkets, '/api/markets', { token: trader.token });
    expect(res.json[0]).toMatchObject({ open_interest_yes: '100.0000', open_interest_no: '40.0000', expired: false });
  });
});

describe('pre-trade limits', () => {
  it('caps total exposure in one market across orders', async () => {
    const market = await createMarket(admin);
    expect((await order(market.id, 'YES', 4000)).status).toBe(201);
    expect(await order(market.id, 'YES', 1)).toMatchObject({ status: 422, json: { code: 'MARKET_LIMIT' } });
  });

  it('caps gross exposure across markets', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await createMarket(admin)).id);
    expect((await order(ids[0], 'YES', 4000)).status).toBe(201);
    expect((await order(ids[1], 'NO', 4000)).status).toBe(201);
    expect(await order(ids[2], 'YES', 2001)).toMatchObject({ status: 422, json: { code: 'GROSS_LIMIT' } });
    expect((await order(ids[2], 'YES', 2000)).status).toBe(201);
    expect(await report()).toMatchObject({ gross_exposure: '5000.00', gross_limit: '5000.00' });
  });

  it('sizes NO orders on their own max loss', async () => {
    const market = await createMarket(admin, { price: 0.05 });
    const res = await order(market.id, 'NO', 20_000);
    expect(res).toMatchObject({ status: 422, json: { code: 'MARKET_LIMIT' } });
    expect(res.json.error).toContain('$19,000.00');
  });

  it('rejects orders in expired markets and holds open positions for settlement', async () => {
    const market = await createMarket(admin);
    const { json: trade } = await order(market.id, 'YES', 100);
    await expire(market.id);
    expect(await order(market.id, 'YES', 1)).toMatchObject({ status: 422, json: { code: 'MARKET_EXPIRED' } });
    expect(await closeTrade(trade.id)).toMatchObject({ status: 409, json: { code: 'MARKET_EXPIRED' } });
    expect((await settleAt(market.id, 'YES')).json.trades_settled).toBe(1);
  });

  it('keeps an audit record of accepted and rejected orders', async () => {
    const market = await createMarket(admin);
    await order(market.id, 'YES', 100);
    await order(market.id, 'YES', 9000);
    const { events } = await report();
    expect(events.map((e) => [e.event_type, e.code])).toEqual([
      ['ORDER_REJECTED', 'MARKET_LIMIT'],
      ['ORDER_ACCEPTED', null],
    ]);
  });
});

describe('drawdown', () => {
  it('halts on unrealized losses, blocks new orders and still allows closing', async () => {
    const [held, other] = [await createMarket(admin), await createMarket(admin)];
    const { json: trade } = await order(held.id, 'YES', 4000);

    await setMark(held.id, 0.3751);
    expect((await getAccount(trader.userId)).status).toBe('ACTIVE');
    await setMark(held.id, 0.375);
    expect(await report()).toMatchObject({ status: 'HALTED', drawdown: '500.00', cash_balance: '10000.00' });

    expect(await order(other.id, 'YES', 1)).toMatchObject({ status: 422, json: { code: 'ACCOUNT_HALTED' } });
    expect(await closeTrade(trade.id)).toMatchObject({ status: 200, json: { realized_pnl: '-500.00' } });
  });

  it('measures from the equity high-water mark and stays halted after a recovery', async () => {
    const market = await createMarket(admin);
    await order(market.id, 'YES', 4000);
    await setMark(market.id, 0.6);
    await setMark(market.id, 0.475);
    expect(await report()).toMatchObject({ high_water_mark: '10400.00', drawdown: '500.00', status: 'HALTED' });
    await setMark(market.id, 0.7);
    expect((await report()).status).toBe('HALTED');
  });
});

describe('closing and settlement', () => {
  it('realizes P&L at the mark and rejects a second close', async () => {
    const market = await createMarket(admin);
    const { json: trade } = await order(market.id, 'YES', 1000);
    await setMark(market.id, 0.7);
    expect((await closeTrade(trade.id)).json.realized_pnl).toBe('200.00');
    expect(await closeTrade(trade.id)).toMatchObject({ status: 409, json: { code: 'POSITION_CLOSED' } });
    expect((await getAccount(trader.userId)).cash_balance).toBe('10200.00');
  });

  it('hides other traders positions', async () => {
    const market = await createMarket(admin);
    const { json: trade } = await order(market.id, 'YES', 10);
    const other = await signupTrader('other@example.com');
    expect((await closeTrade(trade.id, other.token)).status).toBe(404);
  });

  it('settles both sides, then refuses to settle or re-mark', async () => {
    const market = await createMarket(admin, { price: 0.6 });
    const other = await signupTrader('other@example.com');
    await order(market.id, 'NO', 100);
    await order(market.id, 'YES', 100, other.token);
    expect((await settleAt(market.id, 'NO')).json.trades_settled).toBe(2);
    expect((await getAccount(trader.userId)).cash_balance).toBe('10060.00');
    expect((await getAccount(other.userId)).cash_balance).toBe('9940.00');
    expect((await report()).events[0]).toMatchObject({ event_type: 'MARKET_SETTLED', detail: 'Settled NO. Realized P&L +$60.00.' });
    expect((await settleAt(market.id, 'YES')).status).toBe(409);
    expect((await setMark(market.id, 0.5)).status).toBe(409);
  });

  it('loses no more than the gross limit when every position settles against the account', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await createMarket(admin)).id);
    for (const [i, quantity] of [4000, 4000, 2000, 4000].entries()) await order(ids[i], 'YES', quantity);
    for (const id of ids) await settleAt(id, 'NO');
    expect((await getAccount(trader.userId)).cash_balance).toBe('5000.00');
  });
});

describe('concurrency', () => {
  it('cannot exceed a limit with simultaneous orders', async () => {
    const market = await createMarket(admin);
    const results = await Promise.all(Array.from({ length: 10 }, () => order(market.id, 'YES', 1000)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    expect(results.filter((r) => r.json.code === 'MARKET_LIMIT')).toHaveLength(6);
    expect((await report()).gross_exposure).toBe('2000.00');
  });

  it('closes a position once under simultaneous requests', async () => {
    const market = await createMarket(admin);
    const { json: trade } = await order(market.id, 'YES', 1000);
    await setMark(market.id, 0.6);
    const results = await Promise.all(Array.from({ length: 8 }, () => closeTrade(trade.id)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await getAccount(trader.userId)).cash_balance).toBe('10100.00');
  });

  it('stays consistent when orders, marks, closes and settlement overlap', async () => {
    const [a, b] = [await createMarket(admin), await createMarket(admin)];
    const open: string[] = [];
    for (let i = 0; i < 6; i++) open.push((await order(i % 2 ? a.id : b.id, 'YES', 200)).json.id);

    const results = await Promise.all([
      ...open.map((id) => closeTrade(id)),
      ...Array.from({ length: 6 }, (_, i) => order(i % 2 ? a.id : b.id, 'NO', 100)),
      ...[0.52, 0.48, 0.55].flatMap((p) => [setMark(a.id, p), setMark(b.id, p)]),
      settleAt(a.id, 'YES'),
    ]);
    expect(results.every((r) => r.status < 500)).toBe(true);

    const [{ realized }] = await rawQuery<{ realized: string }>(
      `select (10000 + coalesce(sum(realized_pnl), 0))::numeric(14,2)::text as realized from trades`,
    );
    expect((await getAccount(trader.userId)).cash_balance).toBe(realized);
    const stranded = await rawQuery(
      `select 1 from trades t join markets m on m.id = t.market_id where t.status = 'OPEN' and m.market_status = 'RESOLVED'`,
    );
    expect(stranded).toHaveLength(0);
  });
});

describe('reporting', () => {
  it('shows marks and max loss on the blotter', async () => {
    const market = await createMarket(admin);
    await order(market.id, 'NO', 1000);
    await setMark(market.id, 0.45);
    const res = await callRoute<Array<Record<string, unknown>>>(trades, '/api/trades', { token: trader.token });
    expect(res.json[0]).toMatchObject({ side: 'NO', mark_price: '0.4500', max_loss: '500.00', unrealized_pnl: '50.00' });
  });

  it('resets accounts and keeps the audit trail', async () => {
    const market = await createMarket(admin);
    await order(market.id, 'YES', 4000);
    await settleAt(market.id, 'NO');
    expect((await getAccount(trader.userId)).status).toBe('HALTED');
    await callRoute(adminReset, '/api/admin/reset', { token: admin, body: {} });
    const after = await report();
    expect(after).toMatchObject({ status: 'ACTIVE', equity: '10000.00', open_positions: 0 });
    expect(after.events[0].event_type).toBe('ACCOUNT_RESET');
    expect(after.events.some((e) => e.event_type === 'ACCOUNT_HALTED')).toBe(true);
  });
});
