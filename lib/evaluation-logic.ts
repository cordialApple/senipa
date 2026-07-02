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

/**
 * Guard for the funded-account lifecycle: a funded_accounts row should only be
 * created on the transition into FUNDED. Kept pure so it can be unit-tested
 * without a database.
 */
export function shouldCreateFundedRecord(
  newStatus: 'FAILED' | 'FUNDED' | 'EVALUATION',
): boolean {
  return newStatus === 'FUNDED';
}

/**
 * Profit captured at the moment of passing evaluation. Snapshotted onto the
 * funded_accounts row so later balance changes don't rewrite the pass profit.
 */
export function computeEvaluationProfit(
  currentBalance: number,
  startingBalance: number,
): number {
  return currentBalance - startingBalance;
}
