import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readBody, requireAdmin, route, sideSchema } from '@/lib/http';
import { settleMarket } from '@/lib/trading/markets';

const settleSchema = z.object({ market_id: z.string().uuid(), outcome: sideSchema });

export const POST = route(async (request) => {
  await requireAdmin(request);
  const { market_id, outcome } = await readBody(request, settleSchema);
  const tradesSettled = await settleMarket(market_id, outcome);
  return NextResponse.json({ market_id, outcome, trades_settled: tradesSettled });
});
