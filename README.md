# Senipa

Simulated event-contract trading with pre-trade risk limits.

Contracts settle at $1 or $0. Each order is checked against exposure and drawdown limits before booking, and each decision is recorded. No real money or live market data is used.

![Demo session](docs/demo.gif)

*A recorded demo session at 2.5x speed. All data is simulated.*

**Stack:** Next.js 15, React 19, TypeScript, PostgreSQL, Drizzle ORM, Vitest

## Demo

`/demo` runs a 90-second session with no account: three economic releases, a $500 profit target and a $500 drawdown limit.

- **Same Rules.** The session runs in the browser using the server's valuation and risk functions. It does not use the database.
- **Price Model.** Each price is the probability that a random walk ends above zero at the release. A contract at 0.44 settles YES 44% of the time, and prices move more as the release approaches.
- **Order Flow.** Each move in fair value is traded through a simulated order book, and a market maker refills it. Orders fill against displayed size and pay spread and slippage. Recent flow does not predict the outcome.
- **Replay.** `/demo?seed=43` repeats the same prices and outcomes.

## Risk Model

Exposure is the maximum loss at settlement: `price × quantity` for YES, `(1 - price) × quantity` for NO.

| Limit | Default | Scope |
|---|---|---|
| Market | 20% | Exposure in one market |
| Gross | 50% | Exposure across all open positions |
| Drawdown | $500 | Decline in equity from its high-water mark |

- Percentages apply to the lower of cash and equity. Unrealized gains do not add capacity.
- Price changes revalue every affected account. An account that reaches its drawdown limit is halted and may only close positions.
- Trading stops at expiration. Open positions are held to settlement.

## Design

- **Fixed-Point Arithmetic.** Prices, quantities and cash are scaled integers. Exposure rounds up, so limits never understate risk.
- **Pure Risk Check.** `evaluateOrder` has no database access. The server enforces it, and the order ticket uses it to preview limits.
- **Single Lock Order.** Every write locks the market, then accounts in `user_id` order. Concurrent orders cannot use the same capacity.
- **Derived State.** Equity, exposure and drawdown are computed from cash, trades and marks. Only the high-water mark is stored.

## Structure

```
app/(workspace)/    Portfolio, Markets, Blotter, Risk, Operations
app/api/            Validation, authorization, responses
lib/demo/           Demo session and price model
lib/trading/        Arithmetic, valuation, risk, orders, settlement
db/                 Schema, migrations, seed data
```

## Setup

Requires Docker and Node.js 20 or later.

```bash
npm install
npm run demo
```

The application runs at `http://localhost:3000`, with the demo at `/demo`. Create an account to trade. For Operations, sign in as `admin@demo.com` with password `admin123` (local use only).

## Testing

```bash
npm test                  # Unit
npm run demo:up           # Start PostgreSQL
npm run test:integration  # Integration, including concurrency
```

The integration suite truncates its database. Set `DATABASE_URL` to isolate it.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | Required | PostgreSQL connection |
| `JWT_SECRET` | Required | Session signing |
| `DB_DRIVER` | Neon | `pg` for standard PostgreSQL |
| `SIM_STARTING_BALANCE` | `10000` | Opening cash (USD) |
| `RISK_MARKET_LIMIT_PCT` | `0.20` | Market limit |
| `RISK_GROSS_LIMIT_PCT` | `0.50` | Gross limit |
| `RISK_DRAWDOWN_LIMIT` | `500` | Drawdown limit (USD) |

Production builds on Vercel apply migrations before building. Preview builds test pending migrations and roll them back. Elsewhere, run `npm run db:migrate` before each deployment. Migration `0003_risk_limits` moves retired tables and fields to the `archive` schema.

## Limitations

- Prices are set by an administrator. There is no order book or market data feed.
- A halt does not liquidate open positions. Losses may continue to their maximum.
- Offsetting YES and NO positions are not netted.
- Session tokens are held in browser storage. Use HTTP-only cookies before public deployment.
