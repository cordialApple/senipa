import { type Cents, parseCents } from '@/lib/trading/fixed';

export interface RiskConfig {
  startingBalance: Cents;
  drawdownLimit: Cents;
  /** Largest max loss allowed in one market, in basis points of the capital base. */
  marketLimitBps: bigint;
  /** Largest combined max loss across all open positions, in basis points. */
  grossLimitBps: bigint;
}

type Env = Record<string, string | undefined>;

function dollars(env: Env, key: string, fallback: string): Cents {
  const raw = env[key] || fallback;
  let value: Cents;
  try {
    value = parseCents(raw);
  } catch {
    throw new Error(`[config] ${key} must be a dollar amount, got "${raw}"`);
  }
  if (value <= 0n) throw new Error(`[config] ${key} must be greater than zero, got "${raw}"`);
  return value;
}

function fractionBps(env: Env, key: string, fallback: string): bigint {
  const raw = env[key] || fallback;
  const bps = Math.round(Number(raw) * 10_000);
  if (!Number.isFinite(bps) || bps <= 0 || bps > 10_000) {
    throw new Error(`[config] ${key} must be in (0, 1], got "${raw}"`);
  }
  return BigInt(bps);
}

export function parseRiskConfig(env: Env): RiskConfig {
  const config = {
    startingBalance: dollars(env, 'SIM_STARTING_BALANCE', '10000'),
    drawdownLimit: dollars(env, 'RISK_DRAWDOWN_LIMIT', '500'),
    marketLimitBps: fractionBps(env, 'RISK_MARKET_LIMIT_PCT', '0.20'),
    grossLimitBps: fractionBps(env, 'RISK_GROSS_LIMIT_PCT', '0.50'),
  };
  if (config.marketLimitBps > config.grossLimitBps) {
    throw new Error('[config] RISK_MARKET_LIMIT_PCT cannot exceed RISK_GROSS_LIMIT_PCT');
  }
  return config;
}

export const riskConfig = parseRiskConfig(process.env);
