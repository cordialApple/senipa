/**
 * Applies pending migrations and prints the database error when one fails,
 * which `drizzle-kit migrate` does not do in a non-interactive shell.
 *
 *   node scripts/migrate.mjs           apply pending migrations
 *   node scripts/migrate.mjs --check   report the schema state, change nothing
 */
import 'dotenv/config';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';

const migrationsFolder = 'db/migrations';
const check = process.argv.includes('--check');

function describe(error) {
  const cause = error?.cause ?? error;
  return [cause?.code, cause?.message, cause?.detail].filter(Boolean).join(' | ') || String(error);
}

async function readState(client) {
  const { rows: tables } = await client.query(
    `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
  );
  const { rows: history } = await client.query(`select to_regclass('drizzle.__drizzle_migrations') as name`);
  let last = null;
  if (history[0].name) {
    const { rows } = await client.query('select max(created_at) as last from drizzle.__drizzle_migrations');
    last = rows[0].last === null ? null : Number(rows[0].last);
  }
  const pending = readMigrationFiles({ migrationsFolder }).filter((m) => last === null || m.folderMillis > last);
  return { tables: tables.map((t) => t.table_name), last, pending: pending.length };
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15_000 });
try {
  await client.connect();
  const state = await readState(client);
  console.log(`Tables: ${state.tables.join(', ') || 'none'}`);
  console.log(`Last recorded migration: ${state.last ?? 'none'}. Pending: ${state.pending}.`);
  if (!check) {
    await migrate(drizzle(client), { migrationsFolder });
    console.log('Migrations applied.');
  }
} catch (error) {
  console.error(`Migration ${check ? 'check' : 'run'} failed: ${describe(error)}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
