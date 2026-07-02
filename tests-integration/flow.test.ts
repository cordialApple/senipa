/**
 * Flow-level integration contract for the prop-trading platform.
 *
 * These tests drive the REAL Next.js route handlers (imported and invoked with
 * constructed NextRequest objects) against a REAL local Postgres. They exercise
 * the full code path — Zod validation, JWT auth, Drizzle transactions, PnL math,
 * evaluation + settlement — and define the behavioral contract that any
 * reimplementation must satisfy.
 *
 * Every test resets the database first (beforeEach) and builds exactly the
 * fixtures it needs. Numbers are asserted EXACTLY, including the string form
 * Postgres/Drizzle returns for numeric columns (e.g. '10000.00').
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  callRoute,
  closePool,
  createAdmin,
  createMarket,
  getAccount,
  rawQuery,
  resetDb,
  signupTrader,
} from './helpers';

import { POST as signupPOST } from '@/app/api/auth/signup/route';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { GET as accountGET } from '@/app/api/account/route';
import { GET as leaderboardGET } from '@/app/api/leaderboard/route';
import { GET as predictorsGET } from '@/app/api/predictors/route';
import { GET as positionsGET } from '@/app/api/positions/route';
import { GET as activityGET } from '@/app/api/markets/activity/route';
import { POST as marketCreatePOST } from '@/app/api/markets/create/route';
import { POST as updatePricePOST } from '@/app/api/markets/update-price/route';
import { POST as resolvePOST } from '@/app/api/markets/resolve/route';
import { POST as tradePOST } from '@/app/api/trade/route';
import { POST as closePOST } from '@/app/api/trade/close/route';
import { GET as adminFundedGET } from '@/app/api/admin/funded/route';
import { POST as adminResetPOST } from '@/app/api/admin/reset/route';

import { computeRealizedPnl } from '@/lib/pnl';
import { computeTier } from '@/lib/predictorStatus';

let uid = 0;
const uniqueEmail = (p = 'trader') => `${p}-${Date.now()}-${uid++}@example.com`;

/** Move a market's authoritative price via the real admin route. */
async function setPrice(adminToken: string, marketId: string, price: number) {
  const { status } = await callRoute(updatePricePOST, '/api/markets/update-price', {
    token: adminToken,
    body: { marketId, current_price: price },
  });
  expect(status).toBe(200);
}

/** Open a position at the given entry price, move price, and close it. */
async function openAndClose(
  traderToken: string,
  adminToken: string,
  marketId: string,
  args: { positionType: 'YES' | 'NO'; qty: number; entryPrice: number; exitPrice: number },
): Promise<string> {
  await setPrice(adminToken, marketId, args.entryPrice);
  const opened = await callRoute<{ id: string }>(tradePOST, '/api/trade', {
    token: traderToken,
    body: { marketId, position_type: args.positionType, quantity: args.qty },
  });
  expect(opened.status).toBe(201);
  await setPrice(adminToken, marketId, args.exitPrice);
  const closed = await callRoute(closePOST, '/api/trade/close', {
    token: traderToken,
    body: { tradeId: opened.json.id },
  });
  expect(closed.status).toBe(200);
  return opened.json.id;
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closePool();
});

// ───────────────────────────────────────────────────────────── 1. Signup ────
describe('1. Signup', () => {
  it('creates a trader at 10000.00 / EVALUATION, returns a token, rejects duplicates, and surfaces the user', async () => {
    const email = uniqueEmail();
    const { status, json } = await callRoute<{ token: string }>(signupPOST, '/api/auth/signup', {
      body: { email, password: 'password123' },
    });
    expect(status).toBe(201);
    expect(typeof json.token).toBe('string');

    // Account starts at the configured defaults.
    const [row] = await rawQuery<{ current_balance: string; account_status: string; starting_balance: string }>(
      `select a.current_balance, a.account_status, a.starting_balance
         from accounts a join users u on u.id = a.user_id where u.email = $1`,
      [email],
    );
    expect(row.current_balance).toBe('10000.00');
    expect(row.starting_balance).toBe('10000.00');
    expect(row.account_status).toBe('EVALUATION');

    // Duplicate email → 409.
    const dup = await callRoute<{ error: string }>(signupPOST, '/api/auth/signup', {
      body: { email, password: 'password123' },
    });
    expect(dup.status).toBe(409);
    expect(dup.json.error).toBe('Email already registered');

    // Invalid input → 400.
    const bad = await callRoute(signupPOST, '/api/auth/signup', { body: { email: 'nope', password: 'x' } });
    expect(bad.status).toBe(400);

    // User is present (unranked-but-present) on the leaderboard surface.
    const board = await callRoute<Array<{ email: string; accountStatus: string; leaderboardRank: number }>>(
      leaderboardGET,
      '/api/leaderboard',
    );
    const me = board.json.find((r) => r.email === email);
    expect(me).toBeDefined();
    expect(me!.accountStatus).toBe('EVALUATION');
    expect(me!.leaderboardRank).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────── 2. Auth ────
describe('2. Auth', () => {
  it('logs in for a token, 401s unauthenticated protected routes, 403s admin routes for traders', async () => {
    const email = uniqueEmail();
    await signupTrader(email);

    // login → token
    const login = await callRoute<{ token: string; role: string }>(loginPOST, '/api/auth/login', {
      body: { email, password: 'password123' },
    });
    expect(login.status).toBe(200);
    expect(typeof login.json.token).toBe('string');
    expect(login.json.role).toBe('TRADER');

    // wrong password → 401
    const bad = await callRoute(loginPOST, '/api/auth/login', { body: { email, password: 'wrong' } });
    expect(bad.status).toBe(401);

    // protected route without token → 401
    const noAuth = await callRoute<{ error: string }>(accountGET, '/api/account');
    expect(noAuth.status).toBe(401);
    expect(noAuth.json.error).toBe('Unauthorized');

    // admin route with a trader token → 403
    const forbidden = await callRoute<{ error: string }>(marketCreatePOST, '/api/markets/create', {
      token: login.json.token,
      body: {
        title: 'x',
        description: 'y',
        current_price: 0.5,
        expiration_date: new Date(Date.now() + 86_400_000).toISOString(),
        category: 'CRYPTO',
      },
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.json.error).toBe('Forbidden');
  });
});

// ────────────────────────────────────────────────── 3. Market lifecycle ────
describe('3. Market lifecycle', () => {
  it('admin creates a market, rejects an invalid category, and updates price', async () => {
    const admin = await createAdmin();

    // Invalid category → validation error. NOTE: the create route returns 422
    // (Unprocessable Entity) for Zod failures, not 400. This differs from the
    // trade/resolve routes (which use 400). Asserting the ACTUAL contract; the
    // route IS the contract. (Status-code inconsistency is tracked in the report.)
    const badCat = await callRoute(marketCreatePOST, '/api/markets/create', {
      token: admin.token,
      body: {
        title: 'Test',
        description: 'Test',
        current_price: 0.5,
        expiration_date: new Date(Date.now() + 86_400_000).toISOString(),
        category: 'NOT_A_CATEGORY',
      },
    });
    expect(badCat.status).toBe(422);

    // Valid create → 201.
    const market = await createMarket(admin.token, { category: 'POLITICS' });
    expect(market.category).toBe('POLITICS');

    // update-price works.
    const updated = await callRoute<{ id: string; current_price: string }>(updatePricePOST, '/api/markets/update-price', {
      token: admin.token,
      body: { marketId: market.id, current_price: 0.73 },
    });
    expect(updated.status).toBe(200);
    expect(updated.json.current_price).toBe('0.7300');
  });
});

// ──────────────────────────────────────────────────────────── 4. Trading ────
describe('4. Trading', () => {
  it('rejects over-cap trades, accepts valid trades without moving balance, and reflects volume/positions', async () => {
    const admin = await createAdmin();
    const email = uniqueEmail();
    const { token, userId } = await signupTrader(email);
    const market = await createMarket(admin.token, { title: 'Rain?', current_price: 0.5 });

    // Over the 20% position cap: 5000 * 0.5 = 2500 > 0.2 * 10000 = 2000 → 400.
    const over = await callRoute(tradePOST, '/api/trade', {
      token,
      body: { marketId: market.id, position_type: 'YES', quantity: 5000 },
    });
    expect(over.status).toBe(400);

    // Valid trade: 1000 * 0.5 = 500 ≤ 2000 → 201.
    const ok = await callRoute<{ id: string }>(tradePOST, '/api/trade', {
      token,
      body: { marketId: market.id, position_type: 'YES', quantity: 1000 },
    });
    expect(ok.status).toBe(201);

    // Balance only moves on close — still 10000.00 after opening.
    const acct = await getAccount(userId);
    expect(acct.current_balance).toBe('10000.00');

    // Position appears with market_title.
    const positions = await callRoute<Array<{ market_title: string; position_type: string }>>(
      positionsGET,
      '/api/positions',
      { token },
    );
    expect(positions.json).toHaveLength(1);
    expect(positions.json[0].market_title).toBe('Rain?');
    expect(positions.json[0].position_type).toBe('YES');

    // Activity reflects yes volume (1000 * 0.5 = 500) and an anonymized ticker.
    const activity = await callRoute<{
      yes_volume: number;
      no_volume: number;
      recent_trades: Array<{ trader_tag: string }>;
    }>(activityGET, '/api/markets/activity', { token, query: { marketId: market.id } });
    expect(activity.json.yes_volume).toBe(500);
    expect(activity.json.no_volume).toBe(0);
    expect(activity.json.recent_trades).toHaveLength(1);
    expect(activity.json.recent_trades[0].trader_tag).toMatch(/^Trader #[0-9a-f]{4}$/);
  });
});

// ─────────────────────────────────────────────────────── 5. Manual close ────
describe('5. Manual close', () => {
  it('realizes PnL at the moved price, updates balance, and 409s a double-close', async () => {
    const admin = await createAdmin();
    const { token, userId } = await signupTrader(uniqueEmail());
    const market = await createMarket(admin.token, { current_price: 0.5 });

    const open = await callRoute<{ id: string }>(tradePOST, '/api/trade', {
      token,
      body: { marketId: market.id, position_type: 'YES', quantity: 1000 },
    });
    expect(open.status).toBe(201);

    await setPrice(admin.token, market.id, 0.7);

    const close = await callRoute<{ closed: boolean }>(closePOST, '/api/trade/close', {
      token,
      body: { tradeId: open.json.id },
    });
    expect(close.status).toBe(200);

    // realized_pnl matches the pure formula: (0.7 - 0.5) * 1000 = 200. The raw
    // float carries binary rounding (199.999…); the route serializes via
    // toFixed(2), which is what the DB stores.
    const expected = computeRealizedPnl('YES', 0.5, 0.7, 1000);
    expect(expected.toFixed(2)).toBe('200.00');
    const [t] = await rawQuery<{ realized_pnl: string; status: string }>(
      `select realized_pnl, status from trades where id = $1`,
      [open.json.id],
    );
    expect(t.status).toBe('CLOSED');
    expect(t.realized_pnl).toBe('200.00');

    // Balance updated: 10000 + 200 = 10200.00.
    const acct = await getAccount(userId);
    expect(acct.current_balance).toBe('10200.00');

    // Double-close → 409.
    const again = await callRoute<{ error: string }>(closePOST, '/api/trade/close', {
      token,
      body: { tradeId: open.json.id },
    });
    expect(again.status).toBe(409);
  });
});

// ────────────────────────────────────────────────────────── 6. Settlement ────
describe('6. Settlement', () => {
  it('closes open trades with correct PnL — including the NO-at-NO case — and updates drawdown', async () => {
    const admin = await createAdmin();
    const { token, userId } = await signupTrader(uniqueEmail());
    const market = await createMarket(admin.token, { current_price: 0.6 });

    // Entry 0.60 NO. Historical bug: at a NO outcome this must realize +0.60 * qty.
    const open = await callRoute<{ id: string }>(tradePOST, '/api/trade', {
      token,
      body: { marketId: market.id, position_type: 'NO', quantity: 100 },
    });
    expect(open.status).toBe(201);

    const resolve = await callRoute<{ resolved: boolean; tradesSettled: number }>(resolvePOST, '/api/markets/resolve', {
      token: admin.token,
      body: { marketId: market.id, outcome: 'NO' },
    });
    expect(resolve.status).toBe(200);
    expect(resolve.json.tradesSettled).toBe(1);

    // NO at NO outcome: (0.60 - 0) * 100 = +60.
    const expected = computeRealizedPnl('NO', 0.6, 0, 100);
    expect(expected).toBe(60);
    const [t] = await rawQuery<{ realized_pnl: string; status: string }>(
      `select realized_pnl, status from trades where id = $1`,
      [open.json.id],
    );
    expect(t.status).toBe('CLOSED');
    expect(t.realized_pnl).toBe('60.00');

    // Balance 10060.00, peak advanced, drawdown 0.
    const acct = await getAccount(userId);
    expect(acct.current_balance).toBe('10060.00');
    expect(acct.peak_balance).toBe('10060.00');
    expect(acct.current_drawdown).toBe('0.00');

    // Market is now resolved.
    const [m] = await rawQuery<{ market_status: string; resolved_outcome: string }>(
      `select market_status, resolved_outcome from markets where id = $1`,
      [market.id],
    );
    expect(m.market_status).toBe('RESOLVED');
    expect(m.resolved_outcome).toBe('NO');

    // Re-resolving an already-resolved market → 409.
    const again = await callRoute(resolvePOST, '/api/markets/resolve', {
      token: admin.token,
      body: { marketId: market.id, outcome: 'NO' },
    });
    expect(again.status).toBe(409);
  });

  it('settling a market with no open trades resolves it and settles 0 trades', async () => {
    const admin = await createAdmin();
    const market = await createMarket(admin.token, { current_price: 0.5 });
    const resolve = await callRoute<{ tradesSettled: number }>(resolvePOST, '/api/markets/resolve', {
      token: admin.token,
      body: { marketId: market.id, outcome: 'YES' },
    });
    expect(resolve.status).toBe(200);
    expect(resolve.json.tradesSettled).toBe(0);
  });
});

// ────────────────────────────────────────────── 7. Evaluation → FUNDED ────
describe('7. Evaluation → FUNDED', () => {
  it('funds an account past the $1000 target with ≥10 closed trades; funded row is created exactly once', async () => {
    const admin = await createAdmin();
    const email = uniqueEmail();
    const { token, userId } = await signupTrader(email);
    const market = await createMarket(admin.token, { current_price: 0.5 });

    // 10 winning closed trades of +100 each: profit 1000, trades_taken 10 → FUNDED.
    for (let i = 0; i < 10; i++) {
      await openAndClose(token, admin.token, market.id, {
        positionType: 'YES',
        qty: 1000,
        entryPrice: 0.5,
        exitPrice: 0.6,
      });
    }

    const acct = await getAccount(userId);
    expect(acct.account_status).toBe('FUNDED');
    expect(acct.current_balance).toBe('11000.00');

    // Exactly one funded_accounts row, evaluation_profit snapshotted at 1000.00.
    let funded = await rawQuery<{ evaluation_profit: string }>(
      `select evaluation_profit from funded_accounts fa join users u on u.id = fa.user_id where u.email = $1`,
      [email],
    );
    expect(funded).toHaveLength(1);
    expect(funded[0].evaluation_profit).toBe('1000.00');

    // Run another settlement AFTER funding — still exactly one funded row.
    const market2 = await createMarket(admin.token, { current_price: 0.5 });
    const extra = await callRoute<{ id: string }>(tradePOST, '/api/trade', {
      token,
      body: { marketId: market2.id, position_type: 'YES', quantity: 1000 },
    });
    expect(extra.status).toBe(201);
    await callRoute(resolvePOST, '/api/markets/resolve', {
      token: admin.token,
      body: { marketId: market2.id, outcome: 'YES' },
    });

    funded = await rawQuery(
      `select evaluation_profit from funded_accounts fa join users u on u.id = fa.user_id where u.email = $1`,
      [email],
    );
    expect(funded).toHaveLength(1);

    // Admin /api/admin/funded lists exactly this account.
    const list = await callRoute<Array<{ user_email: string; evaluation_profit: string }>>(
      adminFundedGET,
      '/api/admin/funded',
      { token: admin.token },
    );
    expect(list.status).toBe(200);
    const listed = list.json.find((r) => r.user_email === email);
    expect(listed).toBeDefined();
    expect(listed!.evaluation_profit).toBe('1000.00');
  });
});

// ──────────────────────────────────────────────────────── 8. Failure path ────
describe('8. Failure path', () => {
  it('breaching max drawdown ($500) flips the account to FAILED', async () => {
    const admin = await createAdmin();
    const { token, userId } = await signupTrader(uniqueEmail());
    const market = await createMarket(admin.token, { current_price: 0.5 });

    // YES 1100 @ 0.5 (position value 550 ≤ 2000), price → 0 ⇒ realized -550.
    // Drawdown 550 > max 500 → FAILED.
    await openAndClose(token, admin.token, market.id, {
      positionType: 'YES',
      qty: 1100,
      entryPrice: 0.5,
      exitPrice: 0,
    });

    const acct = await getAccount(userId);
    expect(acct.current_balance).toBe('9450.00');
    expect(acct.current_drawdown).toBe('550.00');
    expect(acct.account_status).toBe('FAILED');
  });
});

// ─────────────────────────────────────────────── 9. Predictor statuses ────
describe('9. Predictor statuses', () => {
  it('reports per-category closed_count / accuracy / tier consistent with computeTier', async () => {
    const admin = await createAdmin();
    const email = uniqueEmail();
    const { token, userId } = await signupTrader(email);
    const market = await createMarket(admin.token, { current_price: 0.5, category: 'CRYPTO' });

    // 5 closed CRYPTO trades: 4 wins (+10) and 1 loss (-10) → accuracy 0.8.
    for (let i = 0; i < 4; i++) {
      await openAndClose(token, admin.token, market.id, {
        positionType: 'YES',
        qty: 100,
        entryPrice: 0.5,
        exitPrice: 0.6,
      });
    }
    await openAndClose(token, admin.token, market.id, {
      positionType: 'YES',
      qty: 100,
      entryPrice: 0.5,
      exitPrice: 0.4,
    });

    const res = await callRoute<{
      me: { categories: Array<{ category: string; closed_count: number; accuracy: number; tier: string }> } | null;
    }>(predictorsGET, '/api/predictors', { token });
    expect(res.status).toBe(200);

    const crypto = res.json.me!.categories.find((c) => c.category === 'CRYPTO');
    expect(crypto).toBeDefined();
    expect(crypto!.closed_count).toBe(5);
    expect(crypto!.accuracy).toBeCloseTo(0.8, 10);
    // Cross-check the tier against the pure function: computeTier(5, 0.8) = BRONZE.
    expect(crypto!.tier).toBe(computeTier(5, 0.8));
    expect(crypto!.tier).toBe('BRONZE');

    // Account survived (small stakes) — still evaluating.
    const acct = await getAccount(userId);
    expect(acct.account_status).toBe('EVALUATION');
  });
});

// ─────────────────────────────────────────────────────── 10. Admin reset ────
describe('10. Admin reset', () => {
  it('resets balances to 10000, clears performance stats/trades, and leaves funded_accounts as-is', async () => {
    const admin = await createAdmin();
    const email = uniqueEmail();
    const { token, userId } = await signupTrader(email);
    const market = await createMarket(admin.token, { current_price: 0.5 });

    // Fund the account (10 winning trades) so there is a funded_accounts row.
    for (let i = 0; i < 10; i++) {
      await openAndClose(token, admin.token, market.id, {
        positionType: 'YES',
        qty: 1000,
        entryPrice: 0.5,
        exitPrice: 0.6,
      });
    }
    expect((await getAccount(userId)).account_status).toBe('FUNDED');

    const reset = await callRoute<{ reset: boolean; accountsReset: number }>(adminResetPOST, '/api/admin/reset', {
      token: admin.token,
    });
    expect(reset.status).toBe(200);
    expect(reset.json.reset).toBe(true);

    // Account back to a fresh EVALUATION state.
    const acct = await getAccount(userId);
    expect(acct.current_balance).toBe('10000.00');
    expect(acct.peak_balance).toBe('10000.00');
    expect(acct.current_drawdown).toBe('0.00');
    expect(acct.trades_taken).toBe(0);
    expect(acct.account_status).toBe('EVALUATION');

    // Trades deleted.
    const trades = await rawQuery<{ count: string }>(`select count(*)::int as count from trades where user_id = $1`, [userId]);
    expect(Number(trades[0].count)).toBe(0);

    // Performance stats cleared to nulls.
    const [perf] = await rawQuery<{ total_profit: string | null; total_trades: number }>(
      `select total_profit, total_trades from performance_stats where user_id = $1`,
      [userId],
    );
    expect(perf.total_profit).toBeNull();
    expect(perf.total_trades).toBe(0);

    // CURRENT BEHAVIOR: admin reset does NOT touch funded_accounts — the row
    // survives the reset. Encoding the contract as implemented today.
    const funded = await rawQuery(`select id from funded_accounts where user_id = $1`, [userId]);
    expect(funded).toHaveLength(1);
  });
});
