import { describe, it, expect } from 'vitest';
import { computeRealizedPnl } from '../lib/pnl';

describe('computeRealizedPnl — four canonical cases (entry=0.60, qty=100)', () => {
  it('YES pos, YES outcome: (1 − 0.60) × 100 = +40', () => {
    expect(computeRealizedPnl('YES', 0.6, 1, 100)).toBe(40);
  });

  it('YES pos, NO outcome: (0 − 0.60) × 100 = −60', () => {
    expect(computeRealizedPnl('YES', 0.6, 0, 100)).toBe(-60);
  });

  it('NO pos, NO outcome: (0.60 − 0) × 100 = +60 (was +40 in buggy code)', () => {
    expect(computeRealizedPnl('NO', 0.6, 0, 100)).toBe(60);
  });

  it('NO pos, YES outcome: (0.60 − 1) × 100 = −40 (was −60 in buggy code)', () => {
    expect(computeRealizedPnl('NO', 0.6, 1, 100)).toBe(-40);
  });
});

describe('computeRealizedPnl — edge values', () => {
  it('entry 0, YES pos, YES outcome: full settlement at 1 = qty', () => {
    expect(computeRealizedPnl('YES', 0, 1, 50)).toBe(50);
  });

  it('entry 1, YES pos, YES outcome: bought at max, no gain', () => {
    expect(computeRealizedPnl('YES', 1, 1, 100)).toBe(0);
  });

  it('entry 0, NO pos, YES outcome: bought NO free, loses full settlement', () => {
    expect(computeRealizedPnl('NO', 0, 1, 100)).toBe(-100);
  });

  it('fractional quantity is handled correctly', () => {
    expect(computeRealizedPnl('YES', 0.5, 1, 2.5)).toBeCloseTo(1.25);
  });

  it('zero quantity yields zero PnL', () => {
    expect(computeRealizedPnl('YES', 0.6, 1, 0)).toBe(0);
    expect(computeRealizedPnl('NO', 0.6, 0, 0)).toBe(0);
  });
});

describe('manual-close parity', () => {
  // The manual-close route (app/api/trade/close/route.ts) and the positions view
  // both compute NO PnL as (entry − currentYesPrice) × qty, matching computeRealizedPnl.
  it('YES pos: closing at settlementYesPrice gives identical PnL via the function and via the manual formula', () => {
    const entry = 0.6;
    const qty = 100;
    const closePrice = 1; // settlement YES price for YES outcome
    expect(computeRealizedPnl('YES', entry, closePrice, qty)).toBe(
      (closePrice - entry) * qty,
    );
  });

  it('NO pos: closing at settlementYesPrice gives identical PnL via the function and via the manual formula', () => {
    const entry = 0.6;
    const qty = 100;
    const closePrice = 0; // settlement YES price for NO outcome
    expect(computeRealizedPnl('NO', entry, closePrice, qty)).toBe(
      (entry - closePrice) * qty,
    );
  });

  it('YES pos: mid-price manual close matches the function', () => {
    const entry = 0.4;
    const qty = 200;
    const midPrice = 0.75;
    expect(computeRealizedPnl('YES', entry, midPrice, qty)).toBe(
      (midPrice - entry) * qty,
    );
  });
});
