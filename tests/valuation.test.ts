import { describe, expect, it } from 'vitest';
import { parseCents, parseScaled4 } from '@/lib/trading/fixed';
import { maxLoss, pnl, type Position, type Side, valueAccount } from '@/lib/trading/valuation';

const p4 = parseScaled4;
const usd = parseCents;
const position = (side: Side, entry: string, mark: string, quantity: string, marketId = 'm1'): Position => ({
  marketId,
  side,
  entryPrice: p4(entry),
  mark: p4(mark),
  quantity: p4(quantity),
});

describe('pnl', () => {
  it.each([
    ['YES', '1', '40.00'],
    ['YES', '0', '-60.00'],
    ['NO', '0', '60.00'],
    ['NO', '1', '-40.00'],
  ] as const)('%s from 0.60, settled at %s, 100 contracts: %s', (side, exit, expected) => {
    expect(pnl(side, p4('0.60'), p4(exit), p4('100'))).toBe(usd(expected));
  });
});

describe('maxLoss', () => {
  it('is the price paid for YES', () => {
    expect(maxLoss('YES', p4('0.05'), p4('20000'))).toBe(usd('1000'));
  });

  it('is one minus the YES price for NO', () => {
    expect(maxLoss('NO', p4('0.05'), p4('20000'))).toBe(usd('19000'));
  });

  it('is never smaller than the realized loss at the worst settlement', () => {
    for (let entry = 1n; entry < 10_000n; entry += 37n) {
      for (const quantity of [1n, 3333n, 12_345n, 99_999_999n]) {
        expect(maxLoss('YES', entry, quantity)).toBeGreaterThanOrEqual(-pnl('YES', entry, 0n, quantity));
        expect(maxLoss('NO', entry, quantity)).toBeGreaterThanOrEqual(-pnl('NO', entry, 10_000n, quantity));
      }
    }
  });
});

describe('valueAccount', () => {
  const account = { cash: usd('10000'), highWaterMark: usd('10000') };

  it('counts unrealized losses in drawdown', () => {
    const v = valueAccount(account, [position('YES', '0.50', '0.30', '2000')]);
    expect(v.unrealizedPnl).toBe(usd('-400'));
    expect(v.equity).toBe(usd('9600'));
    expect(v.drawdown).toBe(usd('400'));
  });

  it('raises the high-water mark on unrealized gains', () => {
    const v = valueAccount(account, [position('NO', '0.50', '0.40', '1000')]);
    expect(v.highWaterMark).toBe(usd('10100'));
    expect(v.drawdown).toBe(0n);
  });

  it('sums YES and NO in one market without netting', () => {
    const v = valueAccount(account, [
      position('YES', '0.50', '0.50', '1000'),
      position('NO', '0.50', '0.50', '1000'),
      position('YES', '0.20', '0.20', '1000', 'm2'),
    ]);
    expect(v.exposureByMarket.get('m1')).toBe(usd('1000'));
    expect(v.grossExposure).toBe(usd('1200'));
  });
});
