import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts } from '@/db/schema';
import { evaluateAccountStatus } from '@/lib/evaluation-logic';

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

  if (newStatus !== 'EVALUATION') {
    await db
      .update(accounts)
      .set({ account_status: newStatus })
      .where(eq(accounts.user_id, userId));
  }
}
