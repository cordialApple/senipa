import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, markets, riskEvents } from '@/db/schema';
import { riskConfig } from '@/lib/config';
import { requireUser, route } from '@/lib/http';
import { openPositions } from '@/lib/trading/accounts';
import { DomainError } from '@/lib/trading/errors';
import { riskReport } from '@/lib/trading/report';

export const GET = route(async (request) => {
  const { userId } = await requireUser(request);

  // One snapshot for cash, positions and marks, so equity cannot mix two states.
  const { account, positions, events } = await db.transaction(
    async (tx) => {
      const [account] = await tx.select().from(accounts).where(eq(accounts.user_id, userId));
      const positions = await openPositions(tx, userId);
      const events = await tx
        .select({
          id: riskEvents.id,
          event_type: riskEvents.event_type,
          code: riskEvents.code,
          detail: riskEvents.detail,
          market_title: markets.title,
          created_at: riskEvents.created_at,
        })
        .from(riskEvents)
        .leftJoin(markets, eq(riskEvents.market_id, markets.id))
        .where(eq(riskEvents.user_id, userId))
        .orderBy(desc(riskEvents.created_at))
        .limit(25);
      return { account, positions, events };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  if (!account) throw new DomainError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');

  return NextResponse.json({ ...riskReport(account, positions, riskConfig), events });
});
