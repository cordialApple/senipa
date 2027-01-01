import { NextResponse } from 'next/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { markets, trades } from '@/db/schema';
import { requireUser, route } from '@/lib/http';

export const GET = route(async (request) => {
  await requireUser(request);
  const openInterest = (side: 'YES' | 'NO') =>
    sql<string>`coalesce(sum(${trades.quantity}) filter (where ${trades.position_type} = ${side}), 0)::text`;

  const rows = await db
    .select({
      id: markets.id,
      title: markets.title,
      description: markets.description,
      category: markets.category,
      price: markets.current_price,
      expires_at: markets.expiration_date,
      expired: sql<boolean>`${markets.expiration_date} <= now()`,
      open_interest_yes: openInterest('YES'),
      open_interest_no: openInterest('NO'),
    })
    .from(markets)
    .leftJoin(trades, and(eq(trades.market_id, markets.id), eq(trades.status, 'OPEN')))
    .where(eq(markets.market_status, 'ACTIVE'))
    .groupBy(markets.id)
    .orderBy(asc(markets.expiration_date), asc(markets.title));
  return NextResponse.json(rows);
});
