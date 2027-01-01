import { describe, expect, it } from 'vitest';
import { parseRiskConfig } from '@/lib/config';

describe('parseRiskConfig', () => {
  it('uses defaults for unset and blank values', () => {
    expect(parseRiskConfig({ RISK_DRAWDOWN_LIMIT: '' })).toEqual({
      startingBalance: 1_000_000n,
      drawdownLimit: 50_000n,
      marketLimitBps: 2000n,
      grossLimitBps: 5000n,
    });
  });

  it('reads overrides', () => {
    const config = parseRiskConfig({ SIM_STARTING_BALANCE: '250000', RISK_GROSS_LIMIT_PCT: '1' });
    expect(config.startingBalance).toBe(25_000_000n);
    expect(config.grossLimitBps).toBe(10_000n);
  });

  it.each([
    { SIM_STARTING_BALANCE: 'abc' },
    { SIM_STARTING_BALANCE: '0' },
    { RISK_DRAWDOWN_LIMIT: '-5' },
    { RISK_MARKET_LIMIT_PCT: '0' },
    { RISK_GROSS_LIMIT_PCT: '1.01' },
    { RISK_MARKET_LIMIT_PCT: '0.6' },
  ])('rejects %o', (env) => {
    expect(() => parseRiskConfig(env)).toThrow(/\[config\]/);
  });
});
