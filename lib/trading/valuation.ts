import { type Cents, notional, notionalCeil, PRICE_ONE, type Scaled4 } from './fixed';

export type Side = 'YES' | 'NO';

export interface Position {
  marketId: string;
  side: Side;
  /** YES-side price at entry. */
  entryPrice: Scaled4;
  /** Current YES-side price. */
  mark: Scaled4;
  quantity: Scaled4;
}

/**
 * P&L at a YES-side exit price. A NO position is short the YES contract, so it
 * gains when the YES price falls.
 */
export function pnl(side: Side, entry: Scaled4, exit: Scaled4, quantity: Scaled4): Cents {
  return notional(side === 'YES' ? exit - entry : entry - exit, quantity);
}

/** The most a position can lose: what was paid for the side that was bought. */
export function maxLoss(side: Side, entry: Scaled4, quantity: Scaled4): Cents {
  return notionalCeil(side === 'YES' ? entry : PRICE_ONE - entry, quantity);
}

export interface Valuation {
  cash: Cents;
  unrealizedPnl: Cents;
  equity: Cents;
  highWaterMark: Cents;
  drawdown: Cents;
  grossExposure: Cents;
  exposureByMarket: Map<string, Cents>;
}

/**
 * Marks an account to market. Exposure is summed per position with no netting
 * between YES and NO in the same market, which overstates risk rather than
 * understating it.
 */
export function valueAccount(
  account: { cash: Cents; highWaterMark: Cents },
  positions: readonly Position[],
): Valuation {
  let unrealizedPnl = 0n;
  let grossExposure = 0n;
  const exposureByMarket = new Map<string, Cents>();

  for (const p of positions) {
    const exposure = maxLoss(p.side, p.entryPrice, p.quantity);
    unrealizedPnl += pnl(p.side, p.entryPrice, p.mark, p.quantity);
    grossExposure += exposure;
    exposureByMarket.set(p.marketId, (exposureByMarket.get(p.marketId) ?? 0n) + exposure);
  }

  const equity = account.cash + unrealizedPnl;
  const highWaterMark = equity > account.highWaterMark ? equity : account.highWaterMark;
  return {
    cash: account.cash,
    unrealizedPnl,
    equity,
    highWaterMark,
    drawdown: highWaterMark - equity,
    grossExposure,
    exposureByMarket,
  };
}
