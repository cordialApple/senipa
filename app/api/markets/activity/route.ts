import { NextRequest, NextResponse } from 'next/server';
import { eq, inArray, desc, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { trades, markets } from '@/db/schema';
import { requireAuth } from '@/lib/auth';

// Optional marketId param — when omitted the endpoint returns per-market
// volume aggregates for all active markets (used by card-level polling).
// When provided it also returns the last 12 trades for that market.
const querySchema = z.object({
  marketId: z.string().uuid().optional(),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  // All market data is behind auth (mirrors /api/markets/route.ts).
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  const parsed = querySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid marketId' }, { status: 400 });
  }
  const { marketId } = parsed.data;

  // ── BATCH MODE ────────────────────────────────────────────────────────────
  // No marketId → return { [marketId]: { yes_volume, no_volume } } for all
  // active markets. Recent trades are NOT included in batch responses.
  if (!marketId) {
    const activeMarkets = await db
      .select({ id: markets.id })
      .from(markets)
      .where(eq(markets.market_status, 'ACTIVE'));

    if (activeMarkets.length === 0) {
      return NextResponse.json({});
    }

    const activeIds = activeMarkets.map((m) => m.id);

    const volumeRows = await db
      .select({
        market_id: trades.market_id,
        position_type: trades.position_type,
        volume: sql<string>`SUM(${trades.quantity}::numeric * ${trades.entry_price}::numeric)`,
      })
      .from(trades)
      .where(inArray(trades.market_id, activeIds))
      .groupBy(trades.market_id, trades.position_type);

    // Seed result map with zeroes so markets with no trades still appear.
    const result: Record<string, { yes_volume: number; no_volume: number }> = {};
    for (const m of activeMarkets) {
      result[m.id] = { yes_volume: 0, no_volume: 0 };
    }
    for (const row of volumeRows) {
      if (row.position_type === 'YES') {
        result[row.market_id].yes_volume = Number(row.volume);
      } else {
        result[row.market_id].no_volume = Number(row.volume);
      }
    }

    return NextResponse.json(result);
  }

  // ── SINGLE-MARKET MODE ────────────────────────────────────────────────────
  // Returns volumes + last 12 trades (anonymised).

  // Aggregate YES / NO notional volumes for this market.
  const volumeRows = await db
    .select({
      position_type: trades.position_type,
      volume: sql<string>`COALESCE(SUM(${trades.quantity}::numeric * ${trades.entry_price}::numeric), 0)`,
    })
    .from(trades)
    .where(eq(trades.market_id, marketId))
    .groupBy(trades.position_type);

  let yes_volume = 0;
  let no_volume = 0;
  for (const row of volumeRows) {
    if (row.position_type === 'YES') yes_volume = Number(row.volume);
    else no_volume = Number(row.volume);
  }

  // Last 12 trades, newest first.  Trader identity is anonymised to the
  // first 4 hex characters of the user UUID  ("Trader #a3f2").
  const recentTrades = await db
    .select({
      trader_tag: sql<string>`'Trader #' || LOWER(SUBSTRING(${trades.user_id}::text, 1, 4))`,
      position_type: trades.position_type,
      quantity: trades.quantity,
      entry_price: trades.entry_price,
      created_at: trades.created_at,
    })
    .from(trades)
    .where(eq(trades.market_id, marketId))
    .orderBy(desc(trades.created_at))
    .limit(12);

  return NextResponse.json({
    yes_volume,
    no_volume,
    recent_trades: recentTrades,
  });
}
