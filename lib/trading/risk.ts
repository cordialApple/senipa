import { bpsOf, type Cents, formatUsd, PRICE_ONE, type Scaled4 } from './fixed';
import { maxLoss, type Side, type Valuation } from './valuation';

export type RejectCode =
  | 'ACCOUNT_HALTED'
  | 'MARKET_CLOSED'
  | 'MARKET_EXPIRED'
  | 'PRICE_NOT_TRADEABLE'
  | 'MARKET_LIMIT'
  | 'GROSS_LIMIT';

export type Decision =
  | { accepted: true; exposure: Cents }
  | { accepted: false; code: RejectCode; reason: string };

export interface ExposureLimits {
  base: Cents;
  market: Cents;
  gross: Cents;
}

/**
 * Limits scale with the lower of cash and equity. Unrealized gains cannot fund
 * new risk, and unrealized losses shrink it. With a gross limit of 100% or
 * less, an accepted order cannot put the account below zero at settlement.
 */
export function exposureLimits(
  valuation: Pick<Valuation, 'cash' | 'equity'>,
  config: { marketLimitBps: bigint; grossLimitBps: bigint },
): ExposureLimits {
  const base = valuation.cash < valuation.equity ? valuation.cash : valuation.equity;
  return {
    base,
    market: bpsOf(base, config.marketLimitBps),
    gross: bpsOf(base, config.grossLimitBps),
  };
}

export const breachesDrawdown = (drawdown: Cents, limit: Cents): boolean => drawdown >= limit;

export interface OrderContext {
  halted: boolean;
  market: { id: string; active: boolean; expiresAt: Date; price: Scaled4 };
  order: { side: Side; quantity: Scaled4 };
  valuation: Pick<Valuation, 'grossExposure' | 'exposureByMarket'>;
  limits: Pick<ExposureLimits, 'market' | 'gross'>;
  now: Date;
}

const reject = (code: RejectCode, reason: string): Decision => ({ accepted: false, code, reason });

/** Pre-trade check. Pure, so every rule can be tested without a database. */
export function evaluateOrder(ctx: OrderContext): Decision {
  const { market, order, valuation, limits } = ctx;

  if (ctx.halted) return reject('ACCOUNT_HALTED', 'Account halted. Closing trades only.');
  if (!market.active) return reject('MARKET_CLOSED', 'Market settled.');
  if (ctx.now >= market.expiresAt) return reject('MARKET_EXPIRED', 'Market expired. Settlement pending.');
  if (market.price <= 0n || market.price >= PRICE_ONE) {
    return reject('PRICE_NOT_TRADEABLE', 'Price is not tradeable.');
  }

  const exposure = maxLoss(order.side, market.price, order.quantity);
  const marketExposure = (valuation.exposureByMarket.get(market.id) ?? 0n) + exposure;
  if (marketExposure > limits.market) {
    return reject('MARKET_LIMIT', `Market exposure of ${formatUsd(marketExposure)} exceeds the ${formatUsd(limits.market)} limit.`);
  }
  const grossExposure = valuation.grossExposure + exposure;
  if (grossExposure > limits.gross) {
    return reject('GROSS_LIMIT', `Gross exposure of ${formatUsd(grossExposure)} exceeds the ${formatUsd(limits.gross)} limit.`);
  }
  return { accepted: true, exposure };
}
