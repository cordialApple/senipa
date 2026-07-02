/**
 * Pure evaluation decision function — no database access.
 * lib/evaluation.ts calls this after fetching account state from the DB.
 */
export function evaluateAccountStatus(params: {
  currentBalance: number;
  startingBalance: number;
  currentDrawdown: number;
  maxDrawdown: number;
  profitTarget: number;
  tradesTaken: number;
  minTradesRequired: number;
}): 'FAILED' | 'FUNDED' | 'EVALUATION' {
  // FAIL — check in order; first condition wins
  if (params.currentDrawdown > params.maxDrawdown) return 'FAILED';
  if (params.currentBalance < params.startingBalance - params.maxDrawdown)
    return 'FAILED';

  // PASS — only reached if neither FAIL condition triggered
  const profit = params.currentBalance - params.startingBalance;
  if (
    profit >= params.profitTarget &&
    params.tradesTaken >= params.minTradesRequired
  )
    return 'FUNDED';

  return 'EVALUATION';
}
