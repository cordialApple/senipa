import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, markets, riskEvents, trades } from '@/db/schema';
import { lockAccount, revalue, type Tx } from './accounts';
import { DomainError } from './errors';
import { type Cents, formatCents, formatScaled4, formatSignedUsd, parseScaled4, PRICE_ONE, type Scaled4 } from './fixed';
import { pnl, type Side } from './valuation';

async function lockActiveMarket(tx: Tx, marketId: string) {
  const [market] = await tx.select().from(markets).where(eq(markets.id, marketId)).for('update');
  if (!market) throw new DomainError(404, 'MARKET_NOT_FOUND', 'Market not found.');
  if (market.market_status !== 'ACTIVE') {
    throw new DomainError(409, 'MARKET_CLOSED', 'Market is already settled.');
  }
  return market;
}

const openTradesIn = (marketId: string) => and(eq(trades.market_id, marketId), eq(trades.status, 'OPEN'));

/** Sets a new price and revalues every account holding the market, halting any that breach. */
export async function markMarket(marketId: string, price: Scaled4): Promise<typeof markets.$inferSelect> {
  return db.transaction(async (tx) => {
    await lockActiveMarket(tx, marketId);
    const [market] = await tx
      .update(markets)
      .set({ current_price: formatScaled4(price) })
      .where(eq(markets.id, marketId))
      .returning();

    const holders = await tx
      .selectDistinct({ userId: trades.user_id })
      .from(trades)
      .where(openTradesIn(marketId))
      .orderBy(asc(trades.user_id));
    for (const { userId } of holders) await revalue(tx, await lockAccount(tx, userId));
    return market;
  });
}

/** Settles a market at 1 or 0, closes its open trades and credits each account. */
export async function settleMarket(marketId: string, outcome: Side): Promise<number> {
  return db.transaction(async (tx) => {
    await lockActiveMarket(tx, marketId);
    const exit = outcome === 'YES' ? PRICE_ONE : 0n;
    const settledAt = new Date();

    await tx
      .update(markets)
      .set({ market_status: 'RESOLVED', resolved_outcome: outcome, current_price: formatScaled4(exit) })
      .where(eq(markets.id, marketId));

    const holders = await tx
      .selectDistinct({ userId: trades.user_id })
      .from(trades)
      .where(openTradesIn(marketId))
      .orderBy(asc(trades.user_id));

    let settled = 0;
    for (const { userId } of holders) {
      await lockAccount(tx, userId);
      const open = await tx
        .select()
        .from(trades)
        .where(and(openTradesIn(marketId), eq(trades.user_id, userId)));

      let total: Cents = 0n;
      for (const trade of open) {
        const realized = pnl(trade.position_type, parseScaled4(trade.entry_price), exit, parseScaled4(trade.quantity));
        total += realized;
        await tx
          .update(trades)
          .set({
            status: 'CLOSED',
            exit_price: formatScaled4(exit),
            realized_pnl: formatCents(realized),
            closed_at: settledAt,
          })
          .where(eq(trades.id, trade.id));
      }
      const [account] = await tx
        .update(accounts)
        .set({ cash_balance: sql`${accounts.cash_balance} + ${formatCents(total)}::numeric` })
        .where(eq(accounts.user_id, userId))
        .returning();
      await tx.insert(riskEvents).values({
        user_id: userId,
        market_id: marketId,
        event_type: 'MARKET_SETTLED',
        detail: `Settled ${outcome}. Realized P&L ${formatSignedUsd(total)}.`,
      });
      await revalue(tx, account);
      settled += open.length;
    }
    return settled;
  });
}
