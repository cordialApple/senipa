import { NextResponse } from 'next/server';
import { z } from 'zod';
import { quantitySchema, readBody, requireUser, route, sideSchema } from '@/lib/http';
import { placeOrder } from '@/lib/trading/orders';

const orderSchema = z.object({
  market_id: z.string().uuid(),
  side: sideSchema,
  quantity: quantitySchema,
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const body = await readBody(request, orderSchema);
  const result = await placeOrder({
    userId: user.userId,
    marketId: body.market_id,
    side: body.side,
    quantity: body.quantity,
  });
  if (!result.accepted) {
    return NextResponse.json({ error: result.reason, code: result.code }, { status: 422 });
  }
  return NextResponse.json(result.trade, { status: 201 });
});
