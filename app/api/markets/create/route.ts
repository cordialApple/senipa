import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { markets } from '@/db/schema';
import { MARKET_CATEGORIES } from '@/lib/categories';
import { priceSchema, readBody, requireAdmin, route } from '@/lib/http';
import { formatScaled4 } from '@/lib/trading/fixed';

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(1000),
  price: priceSchema,
  expires_at: z
    .string()
    .datetime()
    .transform((v) => new Date(v))
    .refine((d) => d > new Date(), 'must be in the future'),
  category: z.enum(MARKET_CATEGORIES),
});

export const POST = route(async (request) => {
  const admin = await requireAdmin(request);
  const body = await readBody(request, createSchema);
  const [market] = await db
    .insert(markets)
    .values({
      title: body.title,
      description: body.description,
      current_price: formatScaled4(body.price),
      expiration_date: body.expires_at,
      category: body.category,
      created_by_admin: admin.userId,
    })
    .returning();
  return NextResponse.json(market, { status: 201 });
});
