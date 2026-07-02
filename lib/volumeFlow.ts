/**
 * Pure helpers for the market activity volume-flow feature.
 *
 * Kept in lib/ so they are importable from both API routes and the
 * Vitest test suite without pulling in any Next.js / browser globals.
 */

export interface VolumeSegments {
  /** YES segment as a percentage (0–100). */
  yes_pct: number;
  /** NO segment as a percentage (0–100). Guaranteed: yes_pct + no_pct === 100. */
  no_pct: number;
}

/**
 * Converts raw YES/NO notional volumes into tug-of-war bar percentages.
 *
 * Rules:
 *  - Returns 50 / 50 when total volume is zero (no trades yet).
 *  - yes_pct is rounded to one decimal place; no_pct = 100 − yes_pct,
 *    so the two values always sum to exactly 100 (modulo IEEE-754 precision,
 *    tested with toBeCloseTo).
 *
 * @param yesVolume  Sum of (quantity × entry_price) for YES positions.
 * @param noVolume   Sum of (quantity × entry_price) for NO positions.
 */
export function computeVolumeSegments(
  yesVolume: number,
  noVolume: number,
): VolumeSegments {
  const total = yesVolume + noVolume;
  if (total === 0) {
    return { yes_pct: 50, no_pct: 50 };
  }
  // Multiply by 1000 then divide by 10 → one decimal place.
  const yes_pct = Math.round((yesVolume / total) * 1000) / 10;
  const no_pct = 100 - yes_pct;
  return { yes_pct, no_pct };
}
