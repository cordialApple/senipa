import { describe, expect, it } from 'vitest';
import { type Cents, parseCents, parseScaled4 } from '@/lib/trading/fixed';
import { breachesDrawdown, evaluateOrder, exposureLimits, type OrderContext } from '@/lib/trading/risk';
import { pnl, type Position, type Side, valueAccount } from '@/lib/trading/valuation';

const config = { marketLimitBps: 2000n, grossLimitBps: 5000n };
const now = new Date('2027-01-01T00:00:00Z');
const usd = parseCents;

function context(
  side: Side,
  quantity: string,
  overrides: { halted?: boolean; market?: Partial<OrderContext['market']>; positions?: Position[]; cash?: Cents } = {},
): OrderContext {
  const cash = overrides.cash ?? usd('10000');
  const valuation = valueAccount({ cash, highWaterMark: cash }, overrides.positions ?? []);
  return {
    halted: overrides.halted ?? false,
    market: { id: 'm1', active: true, expiresAt: new Date('2027-06-30T00:00:00Z'), price: 5000n, ...overrides.market },
    order: { side, quantity: parseScaled4(quantity) },
    valuation,
    limits: exposureLimits(valuation, config),
    now,
  };
}

const held = (marketId: string, quantity: string, mark = 5000n): Position => ({
  marketId,
  side: 'YES',
  entryPrice: 5000n,
  mark,
  quantity: parseScaled4(quantity),
});

const codeOf = (ctx: OrderContext) => {
  const decision = evaluateOrder(ctx);
  return decision.accepted ? 'ACCEPTED' : decision.code;
};

describe('evaluateOrder', () => {
  it('accepts an order exactly at the market limit and rejects one tick over', () => {
    expect(codeOf(context('YES', '4000'))).toBe('ACCEPTED');
    expect(codeOf(context('YES', '4000.02'))).toBe('MARKET_LIMIT');
  });

  it('counts existing exposure in the same market', () => {
    expect(codeOf(context('YES', '2000', { positions: [held('m1', '2001')] }))).toBe('MARKET_LIMIT');
  });

  it('counts exposure across markets', () => {
    const positions = ['a', 'b'].map((id) => held(id, '4000'));
    expect(codeOf(context('YES', '2000', { positions }))).toBe('ACCEPTED');
    expect(codeOf(context('YES', '2001', { positions }))).toBe('GROSS_LIMIT');
  });

  it('sizes a NO order on its own max loss', () => {
    expect(codeOf(context('NO', '20000', { market: { price: 500n } }))).toBe('MARKET_LIMIT');
    expect(codeOf(context('YES', '20000', { market: { price: 500n } }))).toBe('ACCEPTED');
  });

  it('rejects halted accounts, settled markets, expired markets and prices at the bounds', () => {
    expect(codeOf(context('YES', '1', { halted: true }))).toBe('ACCOUNT_HALTED');
    expect(codeOf(context('YES', '1', { market: { active: false } }))).toBe('MARKET_CLOSED');
    expect(codeOf(context('YES', '1', { market: { expiresAt: now } }))).toBe('MARKET_EXPIRED');
    expect(codeOf(context('YES', '1', { market: { price: 0n } }))).toBe('PRICE_NOT_TRADEABLE');
    expect(codeOf(context('YES', '1', { market: { price: 10_000n } }))).toBe('PRICE_NOT_TRADEABLE');
  });
});

describe('exposureLimits', () => {
  it('ignores unrealized gains and shrinks on unrealized losses', () => {
    const gain = valueAccount({ cash: usd('10000'), highWaterMark: usd('10000') }, [held('a', '1000', 9000n)]);
    const loss = valueAccount({ cash: usd('10000'), highWaterMark: usd('10000') }, [held('a', '1000', 1000n)]);
    expect(exposureLimits(gain, config).base).toBe(usd('10000'));
    expect(exposureLimits(loss, config).base).toBe(usd('9600'));
  });
});

it('treats reaching the drawdown limit as a breach', () => {
  expect(breachesDrawdown(usd('499.99'), usd('500'))).toBe(false);
  expect(breachesDrawdown(usd('500'), usd('500'))).toBe(true);
});

it('never lets accepted orders take cash below zero at the worst settlement', () => {
  let seed = 42;
  const random = (max: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % max;
  };
  const fullyInvested = { marketLimitBps: 10_000n, grossLimitBps: 10_000n };
  let accepted = 0;

  for (let run = 0; run < 200; run++) {
    const positions: Position[] = [];
    const cash = usd('10000');
    for (let i = 0; i < 20; i++) {
      const price = BigInt(1 + random(9999));
      const side: Side = random(2) ? 'YES' : 'NO';
      const quantity = BigInt(1 + random(60_000_000));
      const valuation = valueAccount({ cash, highWaterMark: cash }, positions);
      const decision = evaluateOrder({
        halted: false,
        market: { id: `m${i}`, active: true, expiresAt: new Date('2027-06-30'), price },
        order: { side, quantity },
        valuation,
        limits: exposureLimits(valuation, fullyInvested),
        now,
      });
      if (decision.accepted) {
        accepted++;
        positions.push({ marketId: `m${i}`, side, entryPrice: price, mark: price, quantity });
      }
    }
    const worst = positions.reduce(
      (sum, p) => sum + pnl(p.side, p.entryPrice, p.side === 'YES' ? 0n : 10_000n, p.quantity),
      cash,
    );
    expect(worst).toBeGreaterThanOrEqual(0n);
  }
  expect(accepted).toBeGreaterThan(200);
});
