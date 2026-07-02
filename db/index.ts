import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { Pool as PgPool } from 'pg';
import ws from 'ws';
import * as schema from './schema';

// The neon-serverless (WebSocket) driver supports interactive transactions,
// unlike neon-http. In Node serverless route handlers it needs a WebSocket
// implementation provided explicitly.
neonConfig.webSocketConstructor = ws;

// The exported type is anchored to the neon-serverless variant. NodePgDatabase
// is structurally compatible with NeonDatabase for every method used across the
// codebase (select, insert, update, delete, transaction) — the only difference
// is in internal QueryResultHKT tags that do not affect call-site behaviour.
type DbInstance = ReturnType<typeof drizzleNeon<typeof schema>>;

// Lazy singleton: construct the pool on first query so a missing DATABASE_URL
// fails at request time, not at build/import time.
const globalForDb = globalThis as unknown as { db?: DbInstance };

function getDb(): DbInstance {
  if (globalForDb.db) return globalForDb.db;

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set');
  }

  let instance: DbInstance;

  if (process.env.DB_DRIVER === 'pg') {
    // node-postgres path: used for the offline demo and CI against a plain
    // Postgres instance. PgPool and drizzle-orm/node-postgres both support
    // interactive transactions, so all db.transaction() call sites work
    // unchanged at runtime.
    const pool = new PgPool({ connectionString: process.env.DATABASE_URL });
    instance = drizzlePg(pool, { schema }) as unknown as DbInstance;
  } else {
    // Default: Neon serverless WebSocket driver (correct for Vercel / Neon).
    instance = drizzleNeon(new NeonPool({ connectionString: process.env.DATABASE_URL }), { schema });
  }

  // Guard against extra connections during Next.js hot-reload in development.
  if (process.env.NODE_ENV !== 'production') {
    globalForDb.db = instance;
  }
  return instance;
}

export const db = new Proxy({} as DbInstance, {
  get: (_target, prop) => (getDb() as unknown as Record<string | symbol, unknown>)[prop],
});
