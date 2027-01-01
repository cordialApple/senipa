import { NextResponse } from 'next/server';
import { z } from 'zod';
import { priceSchema, readBody, requireAdmin, route } from '@/lib/http';
import { markMarket } from '@/lib/trading/markets';

const markSchema = z.object({ market_id: z.string().uuid(), price: priceSchema });

export const POST = route(async (request) => {
  await requireAdmin(request);
  const { market_id, price } = await readBody(request, markSchema);
  return NextResponse.json(await markMarket(market_id, price));
});
