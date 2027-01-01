import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, markets, riskEvents, trades } from '@/db/schema';
import { DomainError } from './errors';
import { formatCents, formatUsd, parseCents, parseScaled4 } from './fixed';
import { breachesDrawdown } from './risk';
import { type Position, type Valuation, valueAccount } from './valuation';

/**
 * Lock order for every write path: market row first, then account rows in
 * user_id order. Keeping one order prevents deadlocks between orders, marks
 * and settlement.
 */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<Tx, 'select'>;
export type AccountRow = typeof accounts.$inferSelect;

export async function lockAccount(tx: Tx, userId: string): Promise<AccountRow> {
  const [account] = await tx.select().from(accounts).where(eq(accounts.user_id, userId)).for('update');
  if (!account) throw new DomainError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  return account;
}

export async function openPositions(reader: Reader, userId?: string): Promise<Array<Position & { userId: string }>> {
  const rows = await reader
    .select({
      userId: trades.user_id,
      marketId: trades.market_id,
      side: trades.position_type,
      entry: trades.entry_price,
      quantity: trades.quantity,
      mark: markets.current_price,
    })
    .from(trades)
    .innerJoin(markets, eq(trades.market_id, markets.id))
    .where(and(eq(trades.status, 'OPEN'), userId ? eq(trades.user_id, userId) : undefined));

  return rows.map((r) => ({
    userId: r.userId,
    marketId: r.marketId,
    side: r.side,
    entryPrice: parseScaled4(r.entry),
    mark: parseScaled4(r.mark),
    quantity: parseScaled4(r.quantity),
  }));
}

export function valueRow(account: AccountRow, positions: readonly Position[]): Valuation {
  return valueAccount(
    { cash: parseCents(account.cash_balance), highWaterMark: parseCents(account.high_water_mark) },
    positions,
  );
}

/**
 * Marks an account to market, raises its high-water mark and halts it if the
 * drawdown limit is reached. The caller must hold the account lock. A halt is
 * permanent until an administrator resets the account.
 */
export async function revalue(
  tx: Tx,
  account: AccountRow,
): Promise<{ valuation: Valuation; halted: boolean }> {
  const valuation = valueRow(account, await openPositions(tx, account.user_id));
  const breached = breachesDrawdown(valuation.drawdown, parseCents(account.drawdown_limit));
  const newlyHalted = breached && account.status === 'ACTIVE';
  const highWaterMark = formatCents(valuation.highWaterMark);

  if (newlyHalted || highWaterMark !== account.high_water_mark) {
    await tx
      .update(accounts)
      .set({
        high_water_mark: highWaterMark,
        ...(newlyHalted ? { status: 'HALTED' as const, halted_at: new Date() } : {}),
      })
      .where(eq(accounts.id, account.id));
  }
  if (newlyHalted) {
    await tx.insert(riskEvents).values({
      user_id: account.user_id,
      event_type: 'ACCOUNT_HALTED',
      code: 'DRAWDOWN_LIMIT',
      detail: `Drawdown of ${formatUsd(valuation.drawdown)} reached the limit of ${formatUsd(parseCents(account.drawdown_limit))}.`,
    });
  }
  return { valuation, halted: newlyHalted || account.status === 'HALTED' };
}
