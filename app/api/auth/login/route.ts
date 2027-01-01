import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { users } from '@/db/schema';
import { readBody, route } from '@/lib/http';
import { signToken } from '@/lib/jwt';
import { DomainError } from '@/lib/trading/errors';

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export const POST = route(async (request) => {
  const { email, password } = await readBody(request, loginSchema);
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new DomainError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  const token = await signToken({ userId: user.id, email: user.email, role: user.role });
  return NextResponse.json({ token, role: user.role });
});
