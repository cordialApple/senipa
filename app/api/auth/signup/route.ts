import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/db';
import { users, accounts, performanceStats } from '@/db/schema';
import { signToken } from '@/lib/jwt';
import { recomputeAllRanks } from '@/lib/leaderboard';
import { evalConfig } from '@/lib/config';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', issues: parsed.error.issues }, { status: 400 });
  }

  const { email, password } = parsed.data;
  const password_hash = await bcrypt.hash(password, 12);

  const startingBalance = evalConfig.STARTING_BALANCE.toFixed(2);

  try {
    const result = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, password_hash, role: 'TRADER' })
        .returning({ id: users.id, email: users.email, role: users.role });

      await tx.insert(accounts).values({
        user_id: user.id,
        starting_balance: startingBalance,
        current_balance: startingBalance,
        peak_balance: startingBalance,
        profit_target: evalConfig.PROFIT_TARGET.toFixed(2),
        max_drawdown: evalConfig.MAX_DRAWDOWN.toFixed(2),
        current_drawdown: '0.00',
        account_status: 'EVALUATION',
        min_trades_required: evalConfig.MIN_TRADES,
        trades_taken: 0,
      });

      await tx.insert(performanceStats).values({
        user_id: user.id,
        total_profit: null,
        win_rate: null,
        total_trades: 0,
        max_drawdown: null,
        leaderboard_rank: null,
      });

      return user;
    });

    // Assign ranks immediately so the new trader appears on the leaderboard
    await recomputeAllRanks();

    const token = await signToken({ userId: result.id, email: result.email, role: result.role });
    return NextResponse.json({ token }, { status: 201 });
  } catch (err: unknown) {
    // Unique violation → duplicate email. Drivers surface this differently: the
    // Neon driver puts "unique" in err.message, while node-postgres wrapped by
    // Drizzle reports "Failed query: ..." and carries the original constraint
    // error (with "unique") on err.cause. Inspect the whole chain so the 409 is
    // returned regardless of DB_DRIVER.
    const chain: string[] = [];
    let cur: unknown = err;
    while (cur instanceof Error) {
      chain.push(cur.message);
      cur = cur.cause;
    }
    if (chain.some((m) => m.includes('unique'))) {
      return NextResponse.json({ error: 'Email already registered' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
