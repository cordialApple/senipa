import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { markets, riskEvents, users } from '@/db/schema';
import { requireAdmin, route } from '@/lib/http';

export const GET = route(async (request) => {
  await requireAdmin(request);
  const rows = await db
    .select({
      id: riskEvents.id,
      email: users.email,
      event_type: riskEvents.event_type,
      code: riskEvents.code,
      detail: riskEvents.detail,
      market_title: markets.title,
      created_at: riskEvents.created_at,
    })
    .from(riskEvents)
    .innerJoin(users, eq(riskEvents.user_id, users.id))
    .leftJoin(markets, eq(riskEvents.market_id, markets.id))
    .orderBy(desc(riskEvents.created_at))
    .limit(50);
  return NextResponse.json(rows);
});
