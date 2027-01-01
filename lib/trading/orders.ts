import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, markets, riskEvents, trades } from '@/db/schema';
import { riskConfig } from '@/lib/config';
import { lockAccount, revalue } from './accounts';
import { DomainError } from './errors';
import { formatCents, formatScaled4, formatUsd, parseScaled4, type Scaled4 } from './fixed';
import { type Decision, evaluateOrder, exposureLimits } from './risk';
import { pnl, type Side } from './valuation';

export type OrderResult =
  | { accepted: true; trade: typeof trades.$inferSelect }
  | Extract<Decision, { accepted: false }>;

/**
 * Checks an order and books it in one transaction. Rejections are returned, not
 * thrown, so the audit record commits with the decision.
 */
export async function placeOrder(input: {
  userId: string;
  marketId: string;
  side: Side;
  quantity: Scaled4;
}): Promise<OrderResult> {
  return db.transaction(async (tx) => {
    // A shared lock holds the price and status still while other orders proceed.
    const [market] = await tx.select().from(markets).where(eq(markets.id, input.marketId)).for('share');
    if (!market) throw new DomainError(404, 'MARKET_NOT_FOUND', 'Market not found.');

    const account = await lockAccount(tx, input.userId);
    const { valuation, halted } = await revalue(tx, account);
    const decision = evaluateOrder({
      halted,
      market: {
        id: market.id,
        active: market.market_status === 'ACTIVE',
        expiresAt: market.expiration_date,
        price: parseScaled4(market.current_price),
      },
      order: { side: input.side, quantity: input.quantity },
      valuation,
      limits: exposureLimits(valuation, riskConfig),
      now: new Date(),
    });

    const order = `${input.side} ${formatScaled4(input.quantity).replace(/\.?0+$/, '')} at ${market.current_price}`;
    await tx.insert(riskEvents).values({
      user_id: input.userId,
      market_id: market.id,
      event_type: decision.accepted ? 'ORDER_ACCEPTED' : 'ORDER_REJECTED',
      code: decision.accepted ? null : decision.code,
      detail: decision.accepted
        ? `${order}, max loss ${formatUsd(decision.exposure)}.`
        : `${order}. ${decision.reason}`,
    });
    if (!decision.accepted) return decision;

    const [trade] = await tx
      .insert(trades)
      .values({
        user_id: input.userId,
        market_id: market.id,
        position_type: input.side,
        entry_price: market.current_price,
        quantity: formatScaled4(input.quantity),
      })
      .returning();
    return { accepted: true, trade };
  });
}

/** Closes a position at the current mark. Allowed on halted accounts because it only reduces risk. */
export async function closePosition(userId: string, tradeId: string): Promise<typeof trades.$inferSelect> {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ marketId: trades.market_id })
      .from(trades)
      .where(and(eq(trades.id, tradeId), eq(trades.user_id, userId)));
    if (!found) throw new DomainError(404, 'POSITION_NOT_FOUND', 'Position not found.');

    const [market] = await tx.select().from(markets).where(eq(markets.id, found.marketId)).for('share');
    await lockAccount(tx, userId);

    // Read again now that the locks are held: settlement or another close may have won.
    const [trade] = await tx.select().from(trades).where(eq(trades.id, tradeId));
    if (!trade || trade.status !== 'OPEN') {
      throw new DomainError(409, 'POSITION_CLOSED', 'Position is already closed.');
    }
    if (market.expiration_date <= new Date()) {
      throw new DomainError(409, 'MARKET_EXPIRED', 'Market expired. Settlement pending.');
    }

    const realized = formatCents(
      pnl(
        trade.position_type,
        parseScaled4(trade.entry_price),
        parseScaled4(market.current_price),
        parseScaled4(trade.quantity),
      ),
    );
    const [closed] = await tx
      .update(trades)
      .set({ status: 'CLOSED', exit_price: market.current_price, realized_pnl: realized, closed_at: new Date() })
      .where(eq(trades.id, tradeId))
      .returning();
    const [account] = await tx
      .update(accounts)
      .set({ cash_balance: sql`${accounts.cash_balance} + ${realized}::numeric` })
      .where(eq(accounts.user_id, userId))
      .returning();
    await revalue(tx, account);
    return closed;
  });
}
