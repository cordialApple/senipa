import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readBody, requireUser, route } from '@/lib/http';
import { closePosition } from '@/lib/trading/orders';

const closeSchema = z.object({ trade_id: z.string().uuid() });

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const { trade_id } = await readBody(request, closeSchema);
  return NextResponse.json(await closePosition(user.userId, trade_id));
});
