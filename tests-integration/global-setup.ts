/**
 * One-time setup for the whole integration suite (vitest `globalSetup`).
 *
 * Runs in the vitest main process before any test worker starts:
 *   1. Points the runtime at the real Postgres (DB_DRIVER=pg).
 *   2. Applies all Drizzle migrations programmatically against the configured DB
 *      (idempotent — safe to re-run on a already-migrated database).
 *   3. TRUNCATEs every application table (RESTART IDENTITY CASCADE) so each full
 *      run starts from a deterministic empty schema. We do NOT run db/seed.ts —
 *      each test creates exactly the fixtures it needs.
 */
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/senipa';
process.env.DB_DRIVER = 'pg';
process.env.JWT_SECRET = 'test-secret';

import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const TABLES = [
  'performance_stats',
  'funded_accounts',
  'trades',
  'markets',
  'accounts',
  'users',
];

export async function setup(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const dbForMigrate = drizzle(pool);
    await migrate(dbForMigrate, { migrationsFolder: './db/migrations' });
    await pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    await pool.end();
  }
}
