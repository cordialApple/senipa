/**
 * Per-worker environment bootstrap for the integration suite.
 *
 * Runs (as a vitest `setupFiles` entry) BEFORE any test module — and therefore
 * before any route handler, lib/config.ts, or db/index.ts — is imported. The db
 * singleton and evalConfig both read process.env at import/first-use time, so
 * these MUST be in place first.
 *
 * DATABASE_URL defaults to the docker-compose URL but is overridable (e.g. the
 * CI service container uses a different db name). The eval env vars are left
 * UNSET so the code-under-test uses its production defaults (10000 / 1000 / 500
 * / 10 / 0.20) — the flow contract is written against those exact numbers.
 */
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/senipa';
process.env.DB_DRIVER = 'pg';
process.env.JWT_SECRET = 'test-secret';

// Ensure eval config uses defaults regardless of the ambient shell.
delete process.env.EVAL_STARTING_BALANCE;
delete process.env.EVAL_PROFIT_TARGET;
delete process.env.EVAL_MAX_DRAWDOWN;
delete process.env.EVAL_MIN_TRADES;
delete process.env.MAX_POSITION_PCT;
