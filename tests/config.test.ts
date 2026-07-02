/**
 * Tests for lib/config.ts — evaluation parameter parsing.
 *
 * Because config values are computed at module-load time (not inside a
 * function), each test case must reset the module registry so a fresh import
 * picks up the current process.env state.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Save and restore the relevant env vars around every test so they don't bleed.
const ENV_KEYS = [
  'EVAL_STARTING_BALANCE',
  'EVAL_PROFIT_TARGET',
  'EVAL_MAX_DRAWDOWN',
  'EVAL_MIN_TRADES',
  'MAX_POSITION_PCT',
] as const;

beforeEach(() => {
  // Remove all managed env vars before each test
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  vi.resetModules();
});

async function loadConfig() {
  const mod = await import('../lib/config');
  return mod.evalConfig;
}

describe('lib/config — defaults when env vars are unset', () => {
  it('uses the original hardcoded defaults', async () => {
    const cfg = await loadConfig();
    expect(cfg.STARTING_BALANCE).toBe(10_000);
    expect(cfg.PROFIT_TARGET).toBe(1_000);
    expect(cfg.MAX_DRAWDOWN).toBe(500);
    expect(cfg.MIN_TRADES).toBe(10);
    expect(cfg.MAX_POSITION_PCT).toBe(0.2);
  });
});

describe('lib/config — env var overrides', () => {
  it('overrides EVAL_STARTING_BALANCE', async () => {
    vi.stubEnv('EVAL_STARTING_BALANCE', '25000');
    const cfg = await loadConfig();
    expect(cfg.STARTING_BALANCE).toBe(25_000);
  });

  it('overrides EVAL_PROFIT_TARGET', async () => {
    vi.stubEnv('EVAL_PROFIT_TARGET', '2000');
    const cfg = await loadConfig();
    expect(cfg.PROFIT_TARGET).toBe(2_000);
  });

  it('overrides EVAL_MAX_DRAWDOWN', async () => {
    vi.stubEnv('EVAL_MAX_DRAWDOWN', '750');
    const cfg = await loadConfig();
    expect(cfg.MAX_DRAWDOWN).toBe(750);
  });

  it('overrides EVAL_MIN_TRADES', async () => {
    vi.stubEnv('EVAL_MIN_TRADES', '20');
    const cfg = await loadConfig();
    expect(cfg.MIN_TRADES).toBe(20);
  });

  it('overrides MAX_POSITION_PCT', async () => {
    vi.stubEnv('MAX_POSITION_PCT', '0.1');
    const cfg = await loadConfig();
    expect(cfg.MAX_POSITION_PCT).toBe(0.1);
  });

  it('accepts the boundary value of 1.0 for MAX_POSITION_PCT', async () => {
    vi.stubEnv('MAX_POSITION_PCT', '1');
    const cfg = await loadConfig();
    expect(cfg.MAX_POSITION_PCT).toBe(1);
  });
});

describe('lib/config — invalid env vars throw at import time', () => {
  it('throws for a non-numeric EVAL_STARTING_BALANCE', async () => {
    vi.stubEnv('EVAL_STARTING_BALANCE', 'abc');
    await expect(loadConfig()).rejects.toThrow('EVAL_STARTING_BALANCE');
  });

  it('throws for a zero EVAL_PROFIT_TARGET', async () => {
    vi.stubEnv('EVAL_PROFIT_TARGET', '0');
    await expect(loadConfig()).rejects.toThrow('EVAL_PROFIT_TARGET');
  });

  it('throws for a negative EVAL_MAX_DRAWDOWN', async () => {
    vi.stubEnv('EVAL_MAX_DRAWDOWN', '-100');
    await expect(loadConfig()).rejects.toThrow('EVAL_MAX_DRAWDOWN');
  });

  it('throws for a non-integer EVAL_MIN_TRADES', async () => {
    vi.stubEnv('EVAL_MIN_TRADES', '5.5');
    await expect(loadConfig()).rejects.toThrow('EVAL_MIN_TRADES');
  });

  it('throws for MAX_POSITION_PCT > 1', async () => {
    vi.stubEnv('MAX_POSITION_PCT', '1.5');
    await expect(loadConfig()).rejects.toThrow('MAX_POSITION_PCT');
  });

  it('throws for MAX_POSITION_PCT equal to 0', async () => {
    vi.stubEnv('MAX_POSITION_PCT', '0');
    await expect(loadConfig()).rejects.toThrow('MAX_POSITION_PCT');
  });

  it('throws for a negative MAX_POSITION_PCT', async () => {
    vi.stubEnv('MAX_POSITION_PCT', '-0.1');
    await expect(loadConfig()).rejects.toThrow('MAX_POSITION_PCT');
  });
});
