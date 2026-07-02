// Predictor status tiers.
//
// Product intent: a *status* rewards good predictors better than a raw profit
// leaderboard. Tiers are gated on BOTH prediction volume (closed count) and
// accuracy (fraction of closed trades with realized_pnl > 0), so predicting
// more is always progress — volume alone earns the first badge, and higher
// tiers layer an accuracy bar on top of a rising volume bar.
//
// A trader holds the HIGHEST tier whose BOTH conditions they meet. Someone with
// 40 closed trades at 40% accuracy is BRONZE (they clear BRONZE's volume gate
// but miss SILVER's accuracy gate), not GOLD.

export type Tier = 'UNRANKED' | 'BRONZE' | 'SILVER' | 'GOLD' | 'ORACLE';

interface TierDef {
  tier: Tier;
  minClosed: number;
  minAccuracy: number;
}

// Ordered ascending by rank. UNRANKED is the implicit floor (no requirements).
export const TIERS: readonly TierDef[] = [
  { tier: 'BRONZE', minClosed: 5, minAccuracy: 0 },
  { tier: 'SILVER', minClosed: 15, minAccuracy: 0.5 },
  { tier: 'GOLD', minClosed: 30, minAccuracy: 0.55 },
  { tier: 'ORACLE', minClosed: 50, minAccuracy: 0.6 },
] as const;

// Rank ordering for sorting/comparison. Higher number = better tier.
export const TIER_RANK: Record<Tier, number> = {
  UNRANKED: 0,
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
  ORACLE: 4,
};

/**
 * Compute the tier a trader holds given their closed-prediction count and
 * accuracy (0..1 fraction of closed trades that were profitable).
 *
 * Returns the highest tier whose BOTH the volume and accuracy gates are met.
 */
export function computeTier(closedCount: number, accuracy: number): Tier {
  let held: Tier = 'UNRANKED';
  for (const def of TIERS) {
    if (closedCount >= def.minClosed && accuracy >= def.minAccuracy) {
      held = def.tier;
    }
  }
  return held;
}

export interface NextTierProgress {
  tier: Tier;
  // How many more closed predictions are needed to clear the next tier's
  // volume gate (0 if the volume gate is already met and only accuracy blocks).
  tradesNeeded: number;
  // The accuracy the next tier requires (0..1).
  accuracyNeeded: number;
  // Whether the current accuracy already satisfies the next tier's gate.
  accuracyMet: boolean;
}

/**
 * Describe what a trader needs to reach the NEXT tier above the one they hold.
 *
 * Powers incentive hints like "3 more predictions in Crypto to reach Silver"
 * and "Accuracy 48% — need 50% for Silver". Returns null once the trader has
 * reached the top tier (ORACLE) — there is nothing further to earn.
 */
export function nextTierProgress(closedCount: number, accuracy: number): NextTierProgress | null {
  const current = computeTier(closedCount, accuracy);
  const nextRank = TIER_RANK[current] + 1;
  const next = TIERS.find((d) => TIER_RANK[d.tier] === nextRank);
  if (!next) return null; // already ORACLE

  return {
    tier: next.tier,
    tradesNeeded: Math.max(0, next.minClosed - closedCount),
    accuracyNeeded: next.minAccuracy,
    accuracyMet: accuracy >= next.minAccuracy,
  };
}
