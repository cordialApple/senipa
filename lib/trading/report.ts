import type { RiskConfig } from '@/lib/config';
import type { AccountRow } from './accounts';
import { valueRow } from './accounts';
import { formatCents, parseCents } from './fixed';
import { exposureLimits } from './risk';
import type { Position } from './valuation';

/** An account's risk position, formatted for the API. Money is a decimal string, never a float. */
export function riskReport(account: AccountRow, positions: readonly Position[], config: RiskConfig) {
  const v = valueRow(account, positions);
  const limits = exposureLimits(v, config);
  return {
    status: account.status,
    halted_at: account.halted_at,
    starting_balance: account.starting_balance,
    cash_balance: formatCents(v.cash),
    equity: formatCents(v.equity),
    unrealized_pnl: formatCents(v.unrealizedPnl),
    realized_pnl: formatCents(v.cash - parseCents(account.starting_balance)),
    high_water_mark: formatCents(v.highWaterMark),
    drawdown: formatCents(v.drawdown),
    drawdown_limit: account.drawdown_limit,
    gross_exposure: formatCents(v.grossExposure),
    gross_limit: formatCents(limits.gross),
    market_limit: formatCents(limits.market),
    open_positions: positions.length,
    exposure_by_market: Object.fromEntries([...v.exposureByMarket].map(([id, cents]) => [id, formatCents(cents)])),
  };
}

export type RiskReport = ReturnType<typeof riskReport>;
