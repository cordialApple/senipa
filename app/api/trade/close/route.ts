import { NextRequest, NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db/index';
import { accounts, markets, trades } from '@/db/schema';
import { requireAuth } from '@/lib/auth';
import { updateDrawdown } from '@/lib/account';
import { checkEvaluation } from '@/lib/evaluation';
import { updateLeaderboard } from '@/lib/leaderboard';

const closeSchema = z.object({
  tradeId: z.string().uuid(),
});

type CloseResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const body = await request.json();
  const parsed = closeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { tradeId } = parsed.data;

  const now = new Date();

  const result: CloseResult = await db.transaction(async (tx) => {
    // Load the trade and verify ownership / state inside the transaction.
    const [trade] = await tx
      .select()
      .from(trades)
      .where(eq(trades.id, tradeId));

    if (!trade) {
      return { ok: false, status: 404, error: 'Trade not found' };
    }
    if (trade.user_id !== auth.userId) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    if (trade.status !== 'OPEN') {
      return { ok: false, status: 409, error: 'Trade is not open' };
    }

    // Fetch the market (and its authoritative current price) inside the tx.
    const [market] = await tx
      .select()
      .from(markets)
      .where(eq(markets.id, trade.market_id));

    if (!market) {
      return { ok: false, status: 404, error: 'Market not found' };
    }
    // Can't manually close after resolution — settlement handles resolved markets.
    if (market.market_status !== 'ACTIVE') {
      return { ok: false, status: 409, error: 'Market is not active' };
    }

    // Realized PnL at the CURRENT server-side market price, using the exact same
    // YES/NO formula as the unrealized PnL computation in /api/positions.
    const currentPrice = Number(market.current_price);
    const entryPrice = Number(trade.entry_price);
    const quantity = Number(trade.quantity);
    const realized =
      trade.position_type === 'YES'
        ? (currentPrice - entryPrice) * quantity
        : (entryPrice - currentPrice) * quantity;

    // Conditional on status = 'OPEN' so a concurrent settlement or double-click
    // can't close the same trade twice. .returning() tells us if we won the race.
    const closed = await tx
      .update(trades)
      .set({
        status: 'CLOSED',
        realized_pnl: realized.toFixed(2),
        closed_at: now,
      })
      .where(and(eq(trades.id, tradeId), eq(trades.status, 'OPEN')))
      .returning({ id: trades.id });

    if (closed.length === 0) {
      // Lost the race — another writer already closed this trade. No balance change.
      return { ok: false, status: 409, error: 'Trade is not open' };
    }

    // Update balance, then recalculate drawdown atomically — same as settlement.ts.
    // Increment in SQL (current_balance + pnl) instead of read-modify-write in JS:
    // this is atomic and takes a row-level write lock on the account for the rest of
    // the transaction, so a concurrent close of a different trade for the same user
    // can't clobber this PnL or the subsequent drawdown recalculation.
    const [updated] = await tx
      .update(accounts)
      .set({
        current_balance: sql`${accounts.current_balance} + ${realized.toFixed(2)}`,
      })
      .where(eq(accounts.user_id, auth.userId))
      .returning({ current_balance: accounts.current_balance });

    const newBalance = Number(updated.current_balance);

    await updateDrawdown(auth.userId, newBalance, tx);

    return { ok: true };
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  // Post-commit: evaluation and leaderboard are eventually consistent, never in the tx.
  await Promise.all([
    checkEvaluation(auth.userId),
    updateLeaderboard(auth.userId),
  ]);

  return NextResponse.json({ closed: true, tradeId });
}
