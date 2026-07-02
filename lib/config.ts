/**
 * Evaluation configuration — read once at module load time from environment variables.
 * Defaults match the original hardcoded values so behaviour is unchanged when no env
 * vars are set.  If a variable IS set but is not a valid number, we throw immediately
 * so the problem is surfaced at startup rather than at runtime.
 */

function parsePositive(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (isNaN(value) || value <= 0) {
    throw new Error(
      `[config] Invalid env var ${envKey}: expected a positive number, got "${raw}"`,
    );
  }
  return value;
}

function parsePositiveInt(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(
      `[config] Invalid env var ${envKey}: expected a positive integer, got "${raw}"`,
    );
  }
  return value;
}

function parsePct(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (isNaN(value) || value <= 0 || value > 1) {
    throw new Error(
      `[config] Invalid env var ${envKey}: expected a number in (0, 1], got "${raw}"`,
    );
  }
  return value;
}

/**
 * Evaluation parameters.  Override via environment variables; all are optional.
 *
 * EVAL_STARTING_BALANCE  – initial account balance in dollars   (default 10 000)
 * EVAL_PROFIT_TARGET     – profit required to pass evaluation    (default  1 000)
 * EVAL_MAX_DRAWDOWN      – maximum allowed drawdown in dollars   (default    500)
 * EVAL_MIN_TRADES        – minimum trades to pass evaluation     (default     10)
 * MAX_POSITION_PCT       – maximum position size as a fraction of balance (0, 1] (default 0.20)
 */
export const evalConfig = {
  STARTING_BALANCE: parsePositive('EVAL_STARTING_BALANCE', 10_000),
  PROFIT_TARGET: parsePositive('EVAL_PROFIT_TARGET', 1_000),
  MAX_DRAWDOWN: parsePositive('EVAL_MAX_DRAWDOWN', 500),
  MIN_TRADES: parsePositiveInt('EVAL_MIN_TRADES', 10),
  MAX_POSITION_PCT: parsePct('MAX_POSITION_PCT', 0.2),
} as const;
