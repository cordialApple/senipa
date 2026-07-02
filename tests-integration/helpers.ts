/**
 * Shared helpers for the flow-level integration suite.
 *
 * Everything here runs AFTER setup-env.ts has populated process.env, so it is
 * safe to import the real db singleton, schema, and route handlers.
 */
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { db } from '@/db';
import { accounts, users } from '@/db/schema';
import { signToken } from '@/lib/jwt';

const BASE = 'http://localhost:3000';

// Direct pool for truncation + raw assertions that don't go through a route.
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const APP_TABLES = [
  'performance_stats',
  'funded_accounts',
  'trades',
  'markets',
  'accounts',
  'users',
];

/** Wipe every application table so each test starts from a clean, deterministic DB. */
export async function resetDb(): Promise<void> {
  await pool.query(`TRUNCATE ${APP_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
}

/** Run an arbitrary SQL query against the same DB (for low-level assertions). */
export async function rawQuery<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query(text, params);
  return res.rows as T[];
}

export async function closePool(): Promise<void> {
  await pool.end();
}

type RouteHandler = (req: NextRequest) => Promise<NextResponse> | NextResponse;

interface ReqOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string;
  query?: Record<string, string>;
}

/** Build a NextRequest the way Next.js would hand it to a route handler. */
export function makeRequest(path: string, opts: ReqOptions = {}): NextRequest {
  const url = new URL(path, BASE);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) url.searchParams.set(k, v);
  }
  const headers = new Headers();
  if (opts.token) headers.set('Authorization', `Bearer ${opts.token}`);
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(opts.body);
  }
  return new NextRequest(url, { method, headers, body });
}

export interface CallResult<T = unknown> {
  status: number;
  json: T;
}

/** Invoke a route handler and return { status, json }. */
export async function callRoute<T = unknown>(
  handler: RouteHandler,
  path: string,
  opts: ReqOptions = {},
): Promise<CallResult<T>> {
  const res = await handler(makeRequest(path, opts));
  const json = (await res.json()) as T;
  return { status: res.status, json };
}

/** Sign up a trader via the real signup route; returns token + userId. */
export async function signupTrader(
  email: string,
  password = 'password123',
): Promise<{ token: string; userId: string }> {
  const { POST } = await import('@/app/api/auth/signup/route');
  const { status, json } = await callRoute<{ token: string }>(POST, '/api/auth/signup', {
    body: { email, password },
  });
  if (status !== 201) {
    throw new Error(`signupTrader failed (${status}): ${JSON.stringify(json)}`);
  }
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return { token: json.token, userId: user.id };
}

/**
 * Create an ADMIN user directly (signup only mints TRADERs) and return a valid
 * signed token for it. No account row — admins don't trade.
 */
export async function createAdmin(
  email = `admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
): Promise<{ token: string; userId: string; email: string }> {
  const [user] = await db
    .insert(users)
    .values({ email, password_hash: 'x', role: 'ADMIN' })
    .returning({ id: users.id, email: users.email, role: users.role });
  const token = await signToken({ userId: user.id, email: user.email, role: 'ADMIN' });
  return { token, userId: user.id, email };
}

/** Create an ACTIVE market via the real admin create route; returns the market row. */
export async function createMarket(
  adminToken: string,
  overrides: Partial<{
    title: string;
    description: string;
    current_price: number;
    expiration_date: string;
    category: string;
  }> = {},
): Promise<{ id: string; title: string; current_price: string; category: string }> {
  const { POST } = await import('@/app/api/markets/create/route');
  const body = {
    title: overrides.title ?? 'Will it rain tomorrow?',
    description: overrides.description ?? 'A test market',
    current_price: overrides.current_price ?? 0.5,
    expiration_date: overrides.expiration_date ?? new Date(Date.now() + 86_400_000).toISOString(),
    category: overrides.category ?? 'CRYPTO',
  };
  const { status, json } = await callRoute<{ id: string; title: string; current_price: string; category: string }>(
    POST,
    '/api/markets/create',
    { token: adminToken, body },
  );
  if (status !== 201) throw new Error(`createMarket failed (${status}): ${JSON.stringify(json)}`);
  return json;
}

/** Directly read an account row for balance/status assertions. */
export async function getAccount(userId: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.user_id, userId));
  return account;
}
