/**
 * Pure PnL math shared by settlement and manual-close routes.
 *
 * Platform convention: entry_price is always the YES-side market price at open,
 * for BOTH YES and NO positions. A NO position is therefore a short-YES position.
 *
 * @param positionType     'YES' or 'NO'
 * @param entryPrice       YES-side market price at position open
 * @param settlementYesPrice  YES-side price at close/settlement (0 or 1 at settlement)
 * @param quantity         number of shares
 * @returns realized PnL (positive = profit, negative = loss)
 */
export function computeRealizedPnl(
  positionType: 'YES' | 'NO',
  entryPrice: number,
  settlementYesPrice: number,
  quantity: number,
): number {
  if (positionType === 'YES') {
    // Long YES: profits when YES price rises
    return (settlementYesPrice - entryPrice) * quantity;
  }
  // Short YES (NO position): profits when YES price falls
  return (entryPrice - settlementYesPrice) * quantity;
}
