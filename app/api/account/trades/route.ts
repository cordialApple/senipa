import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db/index';
import { markets, trades } from '@/db/schema';
import { requireAuth } from '@/lib/auth';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const rows = await db
    .select({
      id: trades.id,
      market_id: trades.market_id,
      market_title: markets.title,
      position_type: trades.position_type,
      entry_price: trades.entry_price,
      quantity: trades.quantity,
      status: trades.status,
      realized_pnl: trades.realized_pnl,
      created_at: trades.created_at,
      closed_at: trades.closed_at,
      market_current_price: markets.current_price,
      market_status: markets.market_status,
      resolved_outcome: markets.resolved_outcome,
    })
    .from(trades)
    .innerJoin(markets, eq(trades.market_id, markets.id))
    .where(eq(trades.user_id, auth.userId))
    .orderBy(desc(trades.created_at));

  const result = rows.map((row) => {
    const { market_current_price, ...trade } = row;

    if (row.status === 'OPEN') {
      const currentPrice = Number(market_current_price);
      const entryPrice = Number(row.entry_price);
      const quantity = Number(row.quantity);

      const unrealized_pnl =
        row.position_type === 'YES'
          ? (currentPrice - entryPrice) * quantity
          : (entryPrice - currentPrice) * quantity;

      return { ...trade, unrealized_pnl };
    }

    return { ...trade, unrealized_pnl: null };
  });

  return NextResponse.json(result);
}
