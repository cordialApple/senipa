import { NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, users } from '@/db/schema';
import { riskConfig } from '@/lib/config';
import { requireAdmin, route } from '@/lib/http';
import { openPositions } from '@/lib/trading/accounts';
import { riskReport } from '@/lib/trading/report';
import type { Position } from '@/lib/trading/valuation';

export const GET = route(async (request) => {
  await requireAdmin(request);
  const { rows, positions } = await db.transaction(
    async (tx) => ({
      rows: await tx
        .select({ account: accounts, email: users.email })
        .from(accounts)
        .innerJoin(users, eq(accounts.user_id, users.id))
        .orderBy(asc(users.email)),
      positions: await openPositions(tx),
    }),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );

  const byUser = new Map<string, Position[]>();
  for (const p of positions) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
  return NextResponse.json(
    rows.map(({ account, email }) => ({
      user_id: account.user_id,
      email,
      ...riskReport(account, byUser.get(account.user_id) ?? [], riskConfig),
    })),
  );
});
