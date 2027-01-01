import { NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, riskEvents, trades } from '@/db/schema';
import { riskConfig } from '@/lib/config';
import { requireAdmin, route } from '@/lib/http';
import { formatCents, formatUsd } from '@/lib/trading/fixed';

/** Restarts the simulation: deletes trades and restores balances. The audit trail is kept. */
export const POST = route(async (request) => {
  await requireAdmin(request);
  const startingBalance = formatCents(riskConfig.startingBalance);

  const count = await db.transaction(async (tx) => {
    const rows = await tx.select().from(accounts).orderBy(asc(accounts.user_id)).for('update');
    for (const { user_id } of rows) {
      await tx.delete(trades).where(eq(trades.user_id, user_id));
      await tx
        .update(accounts)
        .set({
          starting_balance: startingBalance,
          cash_balance: startingBalance,
          high_water_mark: startingBalance,
          drawdown_limit: formatCents(riskConfig.drawdownLimit),
          status: 'ACTIVE',
          halted_at: null,
        })
        .where(eq(accounts.user_id, user_id));
      await tx.insert(riskEvents).values({
        user_id,
        event_type: 'ACCOUNT_RESET',
        detail: `Account reset to ${formatUsd(riskConfig.startingBalance)}.`,
      });
    }
    return rows.length;
  });
  return NextResponse.json({ accounts_reset: count });
});
