import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, fundedAccounts } from '@/db/schema';
import {
  computeEvaluationProfit,
  evaluateAccountStatus,
  shouldCreateFundedRecord,
} from '@/lib/evaluation-logic';

export async function checkEvaluation(userId: string): Promise<void> {
  const [account] = await db
    .select()
    .from(accounts)
    .where(eq(accounts.user_id, userId));

  if (!account) return;

  // Terminal states are irreversible
  if (account.account_status !== 'EVALUATION') return;

  const newStatus = evaluateAccountStatus({
    currentBalance: Number(account.current_balance),
    startingBalance: Number(account.starting_balance),
    currentDrawdown: Number(account.current_drawdown),
    maxDrawdown: Number(account.max_drawdown),
    profitTarget: Number(account.profit_target),
    tradesTaken: account.trades_taken,
    minTradesRequired: account.min_trades_required,
  });

  if (newStatus === 'EVALUATION') return;

  // Flip the account status. When the trader passes, also open their funded
  // lifecycle record in the same transaction so the two can't diverge.
  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({ account_status: newStatus })
      .where(eq(accounts.user_id, userId));

    if (shouldCreateFundedRecord(newStatus)) {
      const evaluationProfit = computeEvaluationProfit(
        Number(account.current_balance),
        Number(account.starting_balance),
      );
      // checkEvaluation runs post-commit after every settlement and every manual
      // close and can fire concurrently for the same user, so the insert is
      // idempotent: the unique user_id index + ON CONFLICT DO NOTHING guarantees
      // at most one funded_accounts row per trader.
      await tx
        .insert(fundedAccounts)
        .values({
          user_id: userId,
          evaluation_profit: evaluationProfit.toFixed(2),
        })
        .onConflictDoNothing({ target: fundedAccounts.user_id });
    }
  });
}
