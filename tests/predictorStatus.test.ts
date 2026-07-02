import { describe, it, expect } from 'vitest';
import { computeTier, nextTierProgress, TIER_RANK } from '../lib/predictorStatus';

describe('computeTier — volume floor', () => {
  it('is UNRANKED below 5 closed predictions regardless of accuracy', () => {
    expect(computeTier(0, 1)).toBe('UNRANKED');
    expect(computeTier(4, 1)).toBe('UNRANKED');
    expect(computeTier(4, 0)).toBe('UNRANKED');
  });

  it('reaches BRONZE at exactly 5 with no accuracy requirement', () => {
    expect(computeTier(5, 0)).toBe('BRONZE');
    expect(computeTier(5, 1)).toBe('BRONZE');
  });
});

describe('computeTier — exact thresholds', () => {
  it('SILVER at exactly 15 closed and 0.50 accuracy', () => {
    expect(computeTier(15, 0.5)).toBe('SILVER');
  });

  it('stays BRONZE at 15 closed but 0.49 accuracy', () => {
    expect(computeTier(15, 0.49)).toBe('BRONZE');
  });

  it('GOLD at exactly 30 closed and 0.55 accuracy', () => {
    expect(computeTier(30, 0.55)).toBe('GOLD');
  });

  it('stays SILVER at 30 closed but 0.54 accuracy', () => {
    expect(computeTier(30, 0.54)).toBe('SILVER');
  });

  it('ORACLE at exactly 50 closed and 0.60 accuracy', () => {
    expect(computeTier(50, 0.6)).toBe('ORACLE');
  });

  it('stays GOLD at 50 closed but 0.59 accuracy', () => {
    expect(computeTier(50, 0.59)).toBe('GOLD');
  });
});

describe('computeTier — high volume, low accuracy holds the highest BOTH-met tier', () => {
  it('40 trades at 40% accuracy is BRONZE (misses SILVER accuracy gate)', () => {
    expect(computeTier(40, 0.4)).toBe('BRONZE');
  });

  it('100 trades at 20% accuracy is still BRONZE', () => {
    expect(computeTier(100, 0.2)).toBe('BRONZE');
  });

  it('60 trades at 52% is SILVER (clears SILVER, misses GOLD accuracy)', () => {
    expect(computeTier(60, 0.52)).toBe('SILVER');
  });

  it('perfect accuracy but only 12 trades is still BRONZE (misses SILVER volume)', () => {
    expect(computeTier(12, 1)).toBe('BRONZE');
  });
});

describe('nextTierProgress', () => {
  it('UNRANKED trader needs trades to reach BRONZE, no accuracy gate', () => {
    const p = nextTierProgress(2, 0.9);
    expect(p).toEqual({ tier: 'BRONZE', tradesNeeded: 3, accuracyNeeded: 0, accuracyMet: true });
  });

  it('BRONZE trader gets trades + accuracy needed for SILVER', () => {
    const p = nextTierProgress(12, 0.48);
    expect(p?.tier).toBe('SILVER');
    expect(p?.tradesNeeded).toBe(3);
    expect(p?.accuracyNeeded).toBe(0.5);
    expect(p?.accuracyMet).toBe(false);
  });

  it('reports accuracyMet true when only volume blocks the next tier', () => {
    const p = nextTierProgress(20, 0.58); // SILVER now, GOLD needs 30 @ 0.55
    expect(p?.tier).toBe('GOLD');
    expect(p?.tradesNeeded).toBe(10);
    expect(p?.accuracyMet).toBe(true);
  });

  it('reports tradesNeeded 0 when volume already met but accuracy blocks', () => {
    const p = nextTierProgress(40, 0.4); // BRONZE; SILVER needs 15 (met) @ 0.50 (not met)
    expect(p?.tier).toBe('SILVER');
    expect(p?.tradesNeeded).toBe(0);
    expect(p?.accuracyMet).toBe(false);
  });

  it('returns null for an ORACLE (top tier)', () => {
    expect(nextTierProgress(50, 0.6)).toBeNull();
    expect(nextTierProgress(200, 0.99)).toBeNull();
  });
});

describe('TIER_RANK ordering', () => {
  it('orders tiers ascending', () => {
    expect(TIER_RANK.UNRANKED).toBeLessThan(TIER_RANK.BRONZE);
    expect(TIER_RANK.BRONZE).toBeLessThan(TIER_RANK.SILVER);
    expect(TIER_RANK.SILVER).toBeLessThan(TIER_RANK.GOLD);
    expect(TIER_RANK.GOLD).toBeLessThan(TIER_RANK.ORACLE);
  });
});
