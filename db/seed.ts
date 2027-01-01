import "dotenv/config";
import bcrypt from 'bcryptjs';
import { and, eq, gt } from 'drizzle-orm';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.ts';

// Standalone script, does not reuse the global db singleton.
// Driver is selected by env so the same synthetic-data strategy can run
// against a managed Neon database (default) or a plain Postgres in CI
// (set DB_DRIVER=pg), where no Neon secret is available.
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

async function makeDb(): Promise<{ db: NodePgDatabase<typeof schema>; close: () => Promise<void> }> {
  if (process.env.DB_DRIVER === 'pg') {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    return { db: drizzlePg(pool, { schema }), close: () => pool.end() };
  }
  const { neon } = await import('@neondatabase/serverless');
  const { drizzle } = await import('drizzle-orm/neon-http');
  const sql = neon(process.env.DATABASE_URL!);
  return {
    db: drizzle(sql, { schema }) as unknown as NodePgDatabase<typeof schema>,
    close: async () => {},
  };
}

/** 21:00 UTC, the given number of days from now. */
function expiresIn(days: number): Date {
  const date = new Date();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, 21));
}

const shortDate = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// Prices are illustrative and not sourced from any market.
const SAMPLE_MARKETS: Array<Omit<typeof schema.markets.$inferInsert, 'created_by_admin' | 'expiration_date'> & { days: number }> = [
  {
    title: 'FOMC Lowers Target Range',
    days: 60,
    description: 'Settles YES if the FOMC announces a lower federal funds target range by expiration.',
    current_price: '0.6200',
    category: 'RATES',
  },
  {
    title: '10-Year Treasury Yield Above 4.50%',
    days: 3,
    description: 'Settles YES if the 10-year constant maturity yield (Federal Reserve H.15) exceeds 4.50% on any day before expiration.',
    current_price: '0.3500',
    category: 'RATES',
  },
  {
    title: '2s10s Treasury Curve Inverts',
    days: 7,
    description: 'Settles YES if the 10-year minus 2-year constant maturity spread (H.15) is negative on any day before expiration.',
    current_price: '0.1200',
    category: 'RATES',
  },
  {
    title: 'CPI Above 3.0% YoY',
    days: 45,
    description: 'Settles YES if any CPI-U release (BLS, all items, NSA) before expiration exceeds 3.0% over 12 months.',
    current_price: '0.4400',
    category: 'INFLATION',
  },
  {
    title: 'Unemployment Rate Above 4.5%',
    days: 45,
    description: 'Settles YES if any Employment Situation release (BLS) before expiration reports U-3 above 4.5%.',
    current_price: '0.3100',
    category: 'LABOR',
  },
];

async function seed(db: NodePgDatabase<typeof schema>) {
  const passwordHash = await bcrypt.hash('admin123', 12);

  const [admin] = await db
    .insert(schema.users)
    .values({
      email: 'admin@demo.com',
      password_hash: passwordHash,
      role: 'ADMIN',
    })
    .onConflictDoUpdate({
      target: schema.users.email,
      set: { role: 'ADMIN' },
    })
    .returning({ id: schema.users.id });

  // Skip samples that are still trading, so the seed can be rerun to replace expired ones.
  for (const { days, title, ...market } of SAMPLE_MARKETS) {
    const existing = await db
      .select({ id: schema.markets.id })
      .from(schema.markets)
      .where(and(eq(schema.markets.description, market.description), gt(schema.markets.expiration_date, new Date())))
      .limit(1);
    if (existing.length > 0) continue;
    const expiration = expiresIn(days);
    await db.insert(schema.markets).values({
      ...market,
      title: `${title} by ${shortDate(expiration)}`,
      expiration_date: expiration,
      created_by_admin: admin.id,
    });
  }

  console.log('Seed complete. Admin:', admin.id);
}

(async () => {
  const { db, close } = await makeDb();
  try {
    await seed(db);
  } finally {
    await close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
