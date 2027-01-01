import "dotenv/config";
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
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

/** End of the next calendar quarter, so the sample markets are never already expired. */
function settlementDate(now = new Date()): Date {
  const quarter = Math.floor(now.getUTCMonth() / 3);
  return new Date(Date.UTC(now.getUTCFullYear(), (quarter + 2) * 3, 0, 21));
}

const expiry = settlementDate();
const by = expiry.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Prices are illustrative and not sourced from any market.
const SAMPLE_MARKETS: Array<Omit<typeof schema.markets.$inferInsert, 'created_by_admin' | 'expiration_date'>> = [
  {
    title: `FOMC Lowers Target Range by ${by}`,
    description: 'Settles YES if the FOMC announces a lower federal funds target range by expiration.',
    current_price: '0.6200',
    category: 'RATES',
  },
  {
    title: `10-Year Treasury Yield Above 4.50% by ${by}`,
    description: 'Settles YES if the 10-year constant maturity yield (Federal Reserve H.15) exceeds 4.50% on any day before expiration.',
    current_price: '0.3500',
    category: 'RATES',
  },
  {
    title: `2s10s Treasury Curve Inverts by ${by}`,
    description: 'Settles YES if the 10-year minus 2-year constant maturity spread (H.15) is negative on any day before expiration.',
    current_price: '0.1200',
    category: 'RATES',
  },
  {
    title: `CPI Above 3.0% YoY by ${by}`,
    description: 'Settles YES if any CPI-U release (BLS, all items, NSA) before expiration exceeds 3.0% over 12 months.',
    current_price: '0.4400',
    category: 'INFLATION',
  },
  {
    title: `Unemployment Rate Above 4.5% by ${by}`,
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

  // markets has no unique constraint on title, so onConflictDoNothing would
  // insert duplicates on re-seed; guard by title to keep the seed idempotent.
  for (const market of SAMPLE_MARKETS) {
    const existing = await db
      .select({ id: schema.markets.id })
      .from(schema.markets)
      .where(eq(schema.markets.title, market.title))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(schema.markets).values({ ...market, expiration_date: expiry, created_by_admin: admin.id });
    }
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
