import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { type JwtPayload, verifyToken } from '@/lib/jwt';
import { DomainError } from '@/lib/trading/errors';
import { parseScaled4, PRICE_ONE } from '@/lib/trading/fixed';

type Handler = (request: NextRequest) => Promise<NextResponse>;

/** Turns expected failures into one error shape: { error, code }. Anything else is a 500. */
export function route(handler: Handler): Handler {
  return async (request) => {
    try {
      return await handler(request);
    } catch (err) {
      if (err instanceof DomainError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
      }
      if (err instanceof z.ZodError) {
        const issue = err.issues[0];
        const field = issue?.path.join('.');
        return NextResponse.json(
          { error: `${field ? `${field}: ` : ''}${issue?.message ?? 'Invalid input'}`, code: 'INVALID_INPUT' },
          { status: 400 },
        );
      }
      console.error(err);
      return NextResponse.json({ error: 'Internal server error', code: 'INTERNAL' }, { status: 500 });
    }
  };
}

export async function readBody<T extends z.ZodTypeAny>(request: NextRequest, schema: T): Promise<z.output<T>> {
  return schema.parse(await request.json().catch(() => null));
}

export async function requireUser(request: NextRequest): Promise<JwtPayload> {
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) throw new DomainError(401, 'UNAUTHENTICATED', 'Sign in required.');
  try {
    return await verifyToken(header.slice(7));
  } catch {
    throw new DomainError(401, 'UNAUTHENTICATED', 'Session is invalid or has expired.');
  }
}

export async function requireAdmin(request: NextRequest): Promise<JwtPayload> {
  const user = await requireUser(request);
  if (user.role !== 'ADMIN') throw new DomainError(403, 'FORBIDDEN', 'Administrator access required.');
  return user;
}

/** A number or decimal string with at most four decimal places, as a scaled integer. */
const scaled4 = z.union([z.number(), z.string()]).transform((value, ctx) => {
  try {
    return parseScaled4(value);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be a number with at most 4 decimal places' });
    return z.NEVER;
  }
});

export const priceSchema = scaled4.refine((v) => v >= 0n && v <= PRICE_ONE, 'must be between 0 and 1');
export const quantitySchema = scaled4.refine(
  (v) => v > 0n && v <= 10_000_000n * 10_000n,
  'must be greater than 0 and at most 10,000,000',
);
export const sideSchema = z.enum(['YES', 'NO']);
