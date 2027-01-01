import { describe, expect, it } from 'vitest';
import { bpsOf, formatCents, formatScaled4, formatUsd, notional, notionalCeil, parseCents, parseScaled4 } from '@/lib/trading/fixed';

describe('parsing and formatting', () => {
  it.each(['0.00', '0.05', '-0.05', '10000.00', '-6000.00'])('round-trips %s', (text) => {
    expect(formatCents(parseCents(text))).toBe(text);
  });

  it('accepts numbers and short decimals', () => {
    expect(parseScaled4(0.62)).toBe(6200n);
    expect(parseScaled4('1')).toBe(10_000n);
    expect(formatScaled4(1n)).toBe('0.0001');
  });

  it('groups dollars for messages', () => {
    expect(formatUsd(123_456_789n)).toBe('$1,234,567.89');
    expect(formatUsd(-50_000n)).toBe('-$500.00');
    expect(formatUsd(99n)).toBe('$0.99');
  });

  it.each([0.12345, '0.12345', '', 'abc', '1e3', NaN, Infinity])('rejects %s', (input) => {
    expect(() => parseScaled4(input)).toThrow(RangeError);
  });
});

describe('rounding', () => {
  it('rounds P&L half away from zero', () => {
    expect(notional(50n, 10_000n)).toBe(1n); // 0.0050 * 1
    expect(notional(-50n, 10_000n)).toBe(-1n);
    expect(notional(49n, 10_000n)).toBe(0n);
  });

  it('rounds exposure up', () => {
    expect(notionalCeil(1n, 10_000n)).toBe(1n);
    expect(notionalCeil(5000n, 20_000n)).toBe(100n);
  });

  it('stays exact where floats drift', () => {
    const tenth = parseCents('0.10');
    expect(formatCents(tenth + tenth + tenth)).toBe('0.30');
    expect(0.1 + 0.1 + 0.1).not.toBe(0.3);
  });

  it('gives no allowance on a zero or negative base', () => {
    expect(bpsOf(-100n, 5000n)).toBe(0n);
    expect(bpsOf(1_000_000n, 2000n)).toBe(200_000n);
  });
});
