import { NextRequest, NextResponse } from 'next/server';
import { eq, ne } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, performanceStats, trades, users } from '@/db/schema';
import { requireAdmin } from '@/lib/auth';
import { recomputeAllRanks } from '@/lib/leaderboard';
import { evalConfig } from '@/lib/config';

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const traderAccounts = await db
    .select({ user_id: accounts.user_id })
    .from(accounts)
    .leftJoin(users, eq(accounts.user_id, users.id))
    .where(ne(users.role, 'ADMIN'));

  await db.transaction(async (tx) => {
    for (const { user_id } of traderAccounts) {
      // Delete all trades for this user
      await tx.delete(trades).where(eq(trades.user_id, user_id));

      // Reset account to starting state
      const startingBalance = evalConfig.STARTING_BALANCE.toFixed(2);
      await tx
        .update(accounts)
        .set({
          current_balance: startingBalance,
          peak_balance: startingBalance,
          current_drawdown: '0.00',
          trades_taken: 0,
          account_status: 'EVALUATION',
        })
        .where(eq(accounts.user_id, user_id));

      // Reset performance stats to the fresh values used at signup so the
      // leaderboard doesn't show stale profit/win-rate/rank after a reset
      await tx
        .update(performanceStats)
        .set({
          total_profit: null,
          win_rate: null,
          total_trades: 0,
          max_drawdown: null,
          leaderboard_rank: null,
        })
        .where(eq(performanceStats.user_id, user_id));
    }
  });

  // Re-rank all traders so no one is left with null rank after reset
  await recomputeAllRanks();

  return NextResponse.json({ reset: true, accountsReset: traderAccounts.length });
}
