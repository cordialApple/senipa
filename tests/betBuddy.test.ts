import { describe, it, expect } from 'vitest';
import { buildBetBuddySnapshot } from '../lib/betBuddy';

// One day from now — a short-dated market with meaningful time signal
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
// 30 days out — long-dated, low confidence
const inThirtyDays = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

describe('buildBetBuddySnapshot — edge direction', () => {
  it('edge_yes is positive when fair prob > market prob (market underprices YES)', () => {
    // market at 0.30; mean-reversion pulls fair toward 0.50 → fair > 0.30
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.3,
      expirationDate: tomorrow,
      accountBalance: 10_000,
    });
    expect(snap.edge_yes).toBeGreaterThan(0);
    expect(snap.edge_no).toBeLessThan(0);
  });

  it('edge_yes is negative when fair prob < market prob (market overprices YES)', () => {
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.8,
      expirationDate: tomorrow,
      accountBalance: 10_000,
    });
    expect(snap.edge_yes).toBeLessThan(0);
    expect(snap.edge_no).toBeGreaterThan(0);
  });

  it('edge_yes and edge_no sum to zero (they are exact mirrors)', () => {
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.65,
      expirationDate: tomorrow,
      accountBalance: 10_000,
    });
    expect(snap.edge_yes + snap.edge_no).toBeCloseTo(0, 6);
  });
});

describe('buildBetBuddySnapshot — Kelly sizing invariants', () => {
  const prices = [0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 0.9];

  it('recommended_fraction is never negative across a range of prices', () => {
    for (const price of prices) {
      const snap = buildBetBuddySnapshot({
        marketPriceYes: price,
        expirationDate: tomorrow,
        accountBalance: 10_000,
      });
      for (const s of snap.suggestions) {
        expect(s.recommended_fraction).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('recommended_position_value is never negative', () => {
    for (const price of prices) {
      const snap = buildBetBuddySnapshot({
        marketPriceYes: price,
        expirationDate: tomorrow,
        accountBalance: 10_000,
      });
      for (const s of snap.suggestions) {
        expect(s.recommended_position_value).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('recommended_quantity is never negative', () => {
    for (const price of prices) {
      const snap = buildBetBuddySnapshot({
        marketPriceYes: price,
        expirationDate: tomorrow,
        accountBalance: 10_000,
      });
      for (const s of snap.suggestions) {
        expect(s.recommended_quantity).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('half-Kelly + 5% cap: recommended_fraction never exceeds 0.05', () => {
    for (const price of prices) {
      const snap = buildBetBuddySnapshot({
        marketPriceYes: price,
        expirationDate: tomorrow,
        accountBalance: 10_000,
      });
      for (const s of snap.suggestions) {
        expect(s.recommended_fraction).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it('position_value = balance × fraction (within rounding tolerance)', () => {
    const balance = 10_000;
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.4,
      expirationDate: tomorrow,
      accountBalance: balance,
    });
    for (const s of snap.suggestions) {
      expect(s.recommended_position_value).toBeCloseTo(
        balance * s.recommended_fraction,
        0, // within $1 after rounding
      );
    }
  });
});

describe('buildBetBuddySnapshot — recommendation policy', () => {
  it('returns PASS for a 50/50 long-dated market (low confidence, near-zero edge)', () => {
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.5,
      expirationDate: inThirtyDays,
      accountBalance: 10_000,
    });
    expect(snap.recommendation).toBe('PASS');
  });

  it('returns LEAN_YES when confidence is sufficient and edge_yes > 0', () => {
    // Short-dated market at 0.30 → certainty signal high, positive edge → LEAN_YES
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.3,
      expirationDate: tomorrow,
      accountBalance: 10_000,
    });
    // confidence must be ≥ 0.45 and |edge| ≥ 0.02 to get a directional recommendation
    if (snap.confidence >= 0.45 && Math.abs(snap.edge_yes) >= 0.02) {
      expect(snap.recommendation).toBe('LEAN_YES');
    }
  });

  it('returns LEAN_NO when confidence is sufficient and edge_yes < 0', () => {
    const snap = buildBetBuddySnapshot({
      marketPriceYes: 0.8,
      expirationDate: tomorrow,
      accountBalance: 10_000,
    });
    if (snap.confidence >= 0.45 && Math.abs(snap.edge_yes) >= 0.02) {
      expect(snap.recommendation).toBe('LEAN_NO');
    }
  });

  it('fair_prob and market_prob are within [0.01, 0.99]', () => {
    for (const price of [0.01, 0.5, 0.99]) {
      const snap = buildBetBuddySnapshot({
        marketPriceYes: price,
        expirationDate: tomorrow,
        accountBalance: 10_000,
      });
      expect(snap.fair_prob_yes).toBeGreaterThanOrEqual(0.01);
      expect(snap.fair_prob_yes).toBeLessThanOrEqual(0.99);
      expect(snap.market_prob_yes).toBeGreaterThanOrEqual(0.01);
      expect(snap.market_prob_yes).toBeLessThanOrEqual(0.99);
    }
  });
});
