/**
 * Pure comparator for leaderboard rank ordering.
 * Null profit / win-rate are treated as 0 so zero-trade users
 * sort behind any trader who has earned positive profit.
 */
export function rankComparator(
  a: { totalProfit: string | number | null; winRate: string | number | null },
  b: { totalProfit: string | number | null; winRate: string | number | null },
): number {
  const profitDiff = Number(b.totalProfit ?? 0) - Number(a.totalProfit ?? 0);
  if (profitDiff !== 0) return profitDiff;
  return Number(b.winRate ?? 0) - Number(a.winRate ?? 0);
}
