import { sql } from 'drizzle-orm';
import { check, index, numeric, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { MARKET_CATEGORIES } from '../lib/categories.ts';

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
const price = (name: string) => numeric(name, { precision: 5, scale: 4 });
const instant = (name: string) => timestamp(name, { withTimezone: true });

export const userRoleEnum = pgEnum('user_role', ['TRADER', 'ADMIN']);
export const accountStatusEnum = pgEnum('account_status', ['ACTIVE', 'HALTED']);
export const marketStatusEnum = pgEnum('market_status', ['ACTIVE', 'RESOLVED']);
export const resolvedOutcomeEnum = pgEnum('resolved_outcome', ['YES', 'NO']);
export const positionTypeEnum = pgEnum('position_type', ['YES', 'NO']);
export const tradeStatusEnum = pgEnum('trade_status', ['OPEN', 'CLOSED']);
export const marketCategoryEnum = pgEnum('market_category', MARKET_CATEGORIES);
export const riskEventTypeEnum = pgEnum('risk_event_type', [
  'ORDER_ACCEPTED',
  'ORDER_REJECTED',
  'ACCOUNT_HALTED',
  'ACCOUNT_RESET',
  'MARKET_SETTLED',
]);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  password_hash: text('password_hash').notNull(),
  role: userRoleEnum('role').notNull().default('TRADER'),
  created_at: instant('created_at').defaultNow().notNull(),
});

// Equity, drawdown and exposure are derived from cash, open trades and marks.
// Only the high-water mark is stored, because it depends on past marks.
export const accounts = pgTable('accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: uuid('user_id').notNull().unique().references(() => users.id),
  starting_balance: money('starting_balance').notNull(),
  cash_balance: money('cash_balance').notNull(),
  high_water_mark: money('high_water_mark').notNull(),
  drawdown_limit: money('drawdown_limit').notNull(),
  status: accountStatusEnum('status').notNull().default('ACTIVE'),
  halted_at: instant('halted_at'),
  created_at: instant('created_at').defaultNow().notNull(),
});

export const markets = pgTable(
  'markets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    current_price: price('current_price').notNull(),
    expiration_date: instant('expiration_date').notNull(),
    category: marketCategoryEnum('category').notNull().default('OTHER'),
    market_status: marketStatusEnum('market_status').notNull().default('ACTIVE'),
    resolved_outcome: resolvedOutcomeEnum('resolved_outcome'),
    created_by_admin: uuid('created_by_admin').notNull().references(() => users.id),
    created_at: instant('created_at').defaultNow().notNull(),
  },
  (t) => [check('markets_price_range', sql`${t.current_price} between 0 and 1`)],
);

export const trades = pgTable(
  'trades',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    user_id: uuid('user_id').notNull().references(() => users.id),
    market_id: uuid('market_id').notNull().references(() => markets.id),
    position_type: positionTypeEnum('position_type').notNull(),
    // Both prices are quoted on the YES side, including for NO positions.
    entry_price: price('entry_price').notNull(),
    exit_price: price('exit_price'),
    quantity: numeric('quantity', { precision: 12, scale: 4 }).notNull(),
    status: tradeStatusEnum('status').notNull().default('OPEN'),
    realized_pnl: money('realized_pnl'),
    created_at: instant('created_at').defaultNow().notNull(),
    closed_at: instant('closed_at'),
  },
  (t) => [
    index('trades_user_status_idx').on(t.user_id, t.status),
    index('trades_market_status_idx').on(t.market_id, t.status),
    check('trades_quantity_positive', sql`${t.quantity} > 0`),
    check('trades_entry_price_range', sql`${t.entry_price} between 0 and 1`),
  ],
);

// Append-only audit trail of every order decision and account status change.
export const riskEvents = pgTable(
  'risk_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    user_id: uuid('user_id').notNull().references(() => users.id),
    market_id: uuid('market_id').references(() => markets.id),
    event_type: riskEventTypeEnum('event_type').notNull(),
    code: text('code'),
    detail: text('detail').notNull(),
    created_at: instant('created_at').defaultNow().notNull(),
  },
  (t) => [index('risk_events_user_created_idx').on(t.user_id, t.created_at)],
);
