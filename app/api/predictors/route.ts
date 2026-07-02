import { NextRequest, NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { markets, trades, users } from '@/db/schema';
import { requireAuth } from '@/lib/auth';
import { computeTier, nextTierProgress, type Tier } from '@/lib/predictorStatus';

// Per-user, per-category predictor stats computed ON THE FLY from closed
// trades joined to markets. No stats table — freshness over caching at this
// scale; the aggregation is a single grouped query.

interface CategoryStat {
  category: string;
  closed_count: number;
  accuracy: number;
  tier: Tier;
}

interface MeCategoryStat extends CategoryStat {
  nextTierProgress: ReturnType<typeof nextTierProgress>;
}

/** Turn an email into an anonymized handle (local-part before the @). */
function handleFor(email: string | null): string {
  if (!email) return 'anon';
  return email.split('@')[0];
}

function statFor(category: string, closed: number, wins: number): CategoryStat {
  const accuracy = closed > 0 ? wins / closed : 0;
  return { category, closed_count: closed, accuracy, tier: computeTier(closed, accuracy) };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requireAuth(request);
  if (auth instanceof NextResponse) return auth;

  // GROUP BY user + category over closed trades: count and profitable-count.
  const rows = await db
    .select({
      userId: trades.user_id,
      email: users.email,
      category: markets.category,
      closedCount: sql<number>`count(*)`,
      wins: sql<number>`count(*) filter (where ${trades.realized_pnl} > 0)`,
    })
    .from(trades)
    .innerJoin(markets, eq(trades.market_id, markets.id))
    .innerJoin(users, eq(trades.user_id, users.id))
    .where(eq(trades.status, 'CLOSED'))
    .groupBy(trades.user_id, users.email, markets.category);

  // Fold grouped rows into a per-user structure.
  interface Acc {
    userId: string;
    handle: string;
    categories: Map<string, { closed: number; wins: number }>;
    totalClosed: number;
    totalWins: number;
  }
  const byUser = new Map<string, Acc>();

  for (const r of rows) {
    const closed = Number(r.closedCount);
    const wins = Number(r.wins);
    let acc = byUser.get(r.userId);
    if (!acc) {
      acc = { userId: r.userId, handle: handleFor(r.email), categories: new Map(), totalClosed: 0, totalWins: 0 };
      byUser.set(r.userId, acc);
    }
    acc.categories.set(r.category, { closed, wins });
    acc.totalClosed += closed;
    acc.totalWins += wins;
  }

  const usersOut = [...byUser.values()].map((acc) => {
    const categories = [...acc.categories.entries()].map(([category, { closed, wins }]) =>
      statFor(category, closed, wins),
    );
    const overall = statFor('OVERALL', acc.totalClosed, acc.totalWins);
    return { userId: acc.userId, handle: acc.handle, overall, categories };
  });

  // `me` section: per-category stats plus incentive hints for the caller.
  const meAcc = byUser.get(auth.userId);
  let me: {
    userId: string;
    handle: string;
    overall: CategoryStat & { nextTierProgress: ReturnType<typeof nextTierProgress> };
    categories: MeCategoryStat[];
  } | null = null;

  if (meAcc) {
    const categories: MeCategoryStat[] = [...meAcc.categories.entries()].map(([category, { closed, wins }]) => {
      const s = statFor(category, closed, wins);
      return { ...s, nextTierProgress: nextTierProgress(s.closed_count, s.accuracy) };
    });
    const overallStat = statFor('OVERALL', meAcc.totalClosed, meAcc.totalWins);
    me = {
      userId: meAcc.userId,
      handle: meAcc.handle,
      overall: { ...overallStat, nextTierProgress: nextTierProgress(overallStat.closed_count, overallStat.accuracy) },
      categories,
    };
  }

  return NextResponse.json({ users: usersOut, me });
}
