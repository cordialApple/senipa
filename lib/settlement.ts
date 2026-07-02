import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, markets, trades } from '@/db/schema';
import { updateDrawdown } from '@/lib/account';
import { checkEvaluation } from '@/lib/evaluation';
import { updateLeaderboard } from '@/lib/leaderboard';
import { computeRealizedPnl } from '@/lib/pnl';

export async function settleMarket(
  marketId: string,
  outcome: 'YES' | 'NO',
): Promise<number> {
  const openTrades = await db
    .select()
    .from(trades)
    .where(and(eq(trades.market_id, marketId), eq(trades.status, 'OPEN')));

  if (openTrades.length === 0) {
    // Still need to mark the market resolved even with no open trades
    await db
      .update(markets)
      .set({ market_status: 'RESOLVED', resolved_outcome: outcome })
      .where(eq(markets.id, marketId));
    return 0;
  }

  // At settlement the YES price goes to 1 (YES outcome) or 0 (NO outcome).
  // Both position types use this single reference price via computeRealizedPnl.
  const spYes = outcome === 'YES' ? 1 : 0;

  // Aggregate realized PnL per user before entering the transaction
  const userPnl = new Map<string, number>();
  for (const trade of openTrades) {
    const pnl = computeRealizedPnl(
      trade.position_type,
      Number(trade.entry_price),
      spYes,
      Number(trade.quantity),
    );
    userPnl.set(trade.user_id, (userPnl.get(trade.user_id) ?? 0) + pnl);
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    // 1. Close all open trades with their realized_pnl
    for (const trade of openTrades) {
      const realized = computeRealizedPnl(
        trade.position_type,
        Number(trade.entry_price),
        spYes,
        Number(trade.quantity),
      );
      await tx
        .update(trades)
        .set({
          status: 'CLOSED',
          realized_pnl: realized.toFixed(2),
          closed_at: now,
        })
        .where(eq(trades.id, trade.id));
    }

    // 2. Update each affected user's balance, then recalculate drawdown atomically.
    // The balance is incremented in SQL (current_balance + pnl) rather than
    // read-modify-written in JS: this makes the update atomic and, crucially, takes
    // a row-level write lock on the account for the rest of the transaction — so the
    // subsequent updateDrawdown read-modify-write can't be clobbered by a concurrent
    // close of a different trade for the same user.
    for (const [userId, totalPnl] of userPnl) {
      const [updated] = await tx
        .update(accounts)
        .set({
          current_balance: sql`${accounts.current_balance} + ${totalPnl.toFixed(2)}`,
        })
        .where(eq(accounts.user_id, userId))
        .returning({ current_balance: accounts.current_balance });

      const newBalance = Number(updated.current_balance);

      // updateDrawdown runs on the same tx (account row already locked above),
      // so drawdown state is computed and written atomically with the balance.
      await updateDrawdown(userId, newBalance, tx);
    }

    // 3. Resolve the market — must be inside the transaction so it rolls back on any failure
    await tx
      .update(markets)
      .set({ market_status: 'RESOLVED', resolved_outcome: outcome })
      .where(eq(markets.id, marketId));
  });

  // Post-commit: evaluation and leaderboard are eventually consistent, never inside the tx
  const affectedUsers = [...userPnl.keys()];
  await Promise.all(
    affectedUsers.flatMap((userId) => [
      checkEvaluation(userId),
      updateLeaderboard(userId),
    ]),
  );

  return openTrades.length;
}
