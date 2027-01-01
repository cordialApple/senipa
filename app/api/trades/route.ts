import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { markets, trades } from '@/db/schema';
import { requireUser, route } from '@/lib/http';
import { formatCents, parseScaled4 } from '@/lib/trading/fixed';
import { maxLoss, pnl } from '@/lib/trading/valuation';

export const GET = route(async (request) => {
  const { userId } = await requireUser(request);
  const rows = await db
    .select({ trade: trades, title: markets.title, category: markets.category, mark: markets.current_price })
    .from(trades)
    .innerJoin(markets, eq(trades.market_id, markets.id))
    .where(eq(trades.user_id, userId))
    .orderBy(desc(trades.created_at));

  return NextResponse.json(
    rows.map(({ trade, title, category, mark }) => {
      const entry = parseScaled4(trade.entry_price);
      const quantity = parseScaled4(trade.quantity);
      const open = trade.status === 'OPEN';
      return {
        id: trade.id,
        market_id: trade.market_id,
        market_title: title,
        category,
        side: trade.position_type,
        quantity: trade.quantity,
        entry_price: trade.entry_price,
        mark_price: open ? mark : null,
        exit_price: trade.exit_price,
        status: trade.status,
        max_loss: formatCents(maxLoss(trade.position_type, entry, quantity)),
        unrealized_pnl: open ? formatCents(pnl(trade.position_type, entry, parseScaled4(mark), quantity)) : null,
        realized_pnl: trade.realized_pnl,
        created_at: trade.created_at,
        closed_at: trade.closed_at,
      };
    }),
  );
});
