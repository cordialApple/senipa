/**
 * Per-worker environment bootstrap for the integration suite.
 *
 * Runs (as a vitest `setupFiles` entry) BEFORE any test module, and therefore
 * before any route handler, lib/config.ts, or db/index.ts, is imported. The db
 * singleton and evalConfig both read process.env at import/first-use time, so
 * these MUST be in place first.
 *
 * DATABASE_URL defaults to the docker-compose URL and can be overridden (CI uses
 * its own service container). Risk settings are cleared so the suite runs on the
 * defaults: $10,000 cash, $500 drawdown, 20% per market, 50% gross.
 */
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/senipa';
process.env.DB_DRIVER = 'pg';
process.env.JWT_SECRET = 'test-secret';

for (const key of ['SIM_STARTING_BALANCE', 'RISK_DRAWDOWN_LIMIT', 'RISK_MARKET_LIMIT_PCT', 'RISK_GROSS_LIMIT_PCT']) {
  delete process.env[key];
}
