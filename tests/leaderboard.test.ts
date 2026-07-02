import { describe, it, expect } from 'vitest';
import { rankComparator } from '../lib/rank';

type Row = { totalProfit: string | number | null; winRate: string | number | null };

describe('rankComparator', () => {
  it('sorts higher profit first', () => {
    const a: Row = { totalProfit: '100.00', winRate: '0.5000' };
    const b: Row = { totalProfit: '200.00', winRate: '0.5000' };
    expect(rankComparator(a, b)).toBeGreaterThan(0); // b ranks above a
    expect(rankComparator(b, a)).toBeLessThan(0);
  });

  it('breaks profit tie by higher win rate', () => {
    const a: Row = { totalProfit: '100.00', winRate: '0.4000' };
    const b: Row = { totalProfit: '100.00', winRate: '0.6000' };
    expect(rankComparator(a, b)).toBeGreaterThan(0); // b ranks above a
    expect(rankComparator(b, a)).toBeLessThan(0);
  });

  it('returns 0 for identical stats', () => {
    const a: Row = { totalProfit: '50.00', winRate: '0.5000' };
    expect(rankComparator(a, a)).toBe(0);
  });

  it('treats null profit as 0 — positive-profit trader ranks above zero-trade trader', () => {
    const withProfit: Row = { totalProfit: '10.00', winRate: '1.0000' };
    const noTrades: Row = { totalProfit: null, winRate: null };
    expect(rankComparator(noTrades, withProfit)).toBeGreaterThan(0); // withProfit ranks first
  });

  it('treats null win rate as 0 — zero-trade traders with same null profit are equal', () => {
    const a: Row = { totalProfit: null, winRate: null };
    const b: Row = { totalProfit: null, winRate: null };
    expect(rankComparator(a, b)).toBe(0);
  });

  it('numeric profit values work the same as string values', () => {
    const a: Row = { totalProfit: 50, winRate: 0.5 };
    const b: Row = { totalProfit: 100, winRate: 0.5 };
    expect(rankComparator(a, b)).toBeGreaterThan(0);
  });
});
