/**
 * Applies pending migrations in one transaction and prints the database error
 * when one fails, which `drizzle-kit migrate` does not do in a build log.
 *
 *   node scripts/migrate.mjs           apply pending migrations
 *   node scripts/migrate.mjs --check   run them, report the result, roll back
 *
 * The history table is the one drizzle-kit uses. A database created with
 * `drizzle-kit push` has tables but no history, so the migrations it already
 * matches are recorded as applied first.
 */
import 'dotenv/config';
import pg from 'pg';
import { readMigrationFiles } from 'drizzle-orm/migrator';

const check = process.argv.includes('--check');
const migrations = readMigrationFiles({ migrationsFolder: 'db/migrations' });
const HISTORY = 'drizzle.__drizzle_migrations';
const KEPT_TABLES = ['users', 'accounts', 'markets', 'trades'];

// The object that shows each early migration is already in place, in order.
const BASELINE = [
  `select to_regclass('public.users') is not null as present`,
  `select to_regclass('public.funded_accounts') is not null as present`,
  `select exists (select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'markets' and column_name = 'category') as present`,
];

async function record(client, migration) {
  await client.query(`insert into ${HISTORY} (hash, created_at) values ($1, $2)`, [migration.hash, migration.folderMillis]);
}

async function rowCounts(client) {
  const counts = [];
  for (const table of KEPT_TABLES) {
    const { rows } = await client.query(`select count(*)::int as n from public.${table}`);
    counts.push(`${table} ${rows[0].n}`);
  }
  return counts.join(', ');
}

async function run(client) {
  await client.query('create schema if not exists drizzle');
  await client.query(`create table if not exists ${HISTORY} (id serial primary key, hash text not null, created_at bigint)`);

  const readLast = async () => {
    const { rows } = await client.query(`select max(created_at) as last from ${HISTORY}`);
    return rows[0].last === null ? null : Number(rows[0].last);
  };

  if ((await readLast()) === null) {
    for (const [index, query] of BASELINE.entries()) {
      const { rows } = await client.query(query);
      if (!rows[0].present) break;
      await record(client, migrations[index]);
      console.log(`Migration ${index} is already in place. Recorded.`);
    }
  }

  const last = await readLast();
  const pending = migrations.filter((m) => last === null || m.folderMillis > last);
  console.log(`Pending migrations: ${pending.length}.`);
  if (pending.length === 0) return;

  const before = last === null ? null : await rowCounts(client);
  for (const migration of pending) {
    for (const statement of migration.sql) await client.query(statement);
    await record(client, migration);
  }
  const after = await rowCounts(client);
  if (before !== null) {
    console.log(`Rows before: ${before}. After: ${after}.`);
    if (before !== after) throw new Error('Row counts changed during migration.');
  }
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15_000 });
try {
  await client.connect();
  await client.query('begin');
  await client.query(`set local lock_timeout = '10s'`);
  await run(client);
  await client.query(check ? 'rollback' : 'commit');
  console.log(check ? 'Migration check passed. Nothing was changed.' : 'Migrations are up to date.');
} catch (error) {
  await client.query('rollback').catch(() => {});
  const message = [error.code, error.message, error.detail].filter(Boolean).join(' | ');
  console.error(`Migration ${check ? 'check' : 'run'} failed. Nothing was changed. ${message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
