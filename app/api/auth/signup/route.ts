import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/db';
import { accounts, users } from '@/db/schema';
import { riskConfig } from '@/lib/config';
import { readBody, route } from '@/lib/http';
import { signToken } from '@/lib/jwt';
import { DomainError } from '@/lib/trading/errors';
import { formatCents } from '@/lib/trading/fixed';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'must be at least 8 characters'),
});

export const POST = route(async (request) => {
  const { email, password } = await readBody(request, signupSchema);
  const passwordHash = await bcrypt.hash(password, 12);
  const startingBalance = formatCents(riskConfig.startingBalance);

  const user = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({ email, password_hash: passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id, email: users.email, role: users.role });
    if (!created) throw new DomainError(409, 'EMAIL_TAKEN', 'Email is already registered.');

    await tx.insert(accounts).values({
      user_id: created.id,
      starting_balance: startingBalance,
      cash_balance: startingBalance,
      high_water_mark: startingBalance,
      drawdown_limit: formatCents(riskConfig.drawdownLimit),
    });
    return created;
  });

  const token = await signToken({ userId: user.id, email: user.email, role: user.role });
  return NextResponse.json({ token, role: user.role }, { status: 201 });
});
