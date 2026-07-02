import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, fundedAccounts, users } from '@/db/schema';
import { requireAdmin } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const rows = await db
    .select({
      id: fundedAccounts.id,
      user_email: users.email,
      funded_at: fundedAccounts.funded_at,
      evaluation_profit: fundedAccounts.evaluation_profit,
      profit_split_pct: fundedAccounts.profit_split_pct,
      status: fundedAccounts.status,
      current_balance: accounts.current_balance,
    })
    .from(fundedAccounts)
    .leftJoin(users, eq(fundedAccounts.user_id, users.id))
    .leftJoin(accounts, eq(fundedAccounts.user_id, accounts.user_id))
    .orderBy(desc(fundedAccounts.funded_at))
    .limit(50);

  return NextResponse.json(rows);
}
