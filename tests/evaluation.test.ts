import { describe, it, expect } from 'vitest';
import { evaluateAccountStatus } from '../lib/evaluation-logic';

const base = {
  startingBalance: 10_000,
  maxDrawdown: 1_000,
  profitTarget: 800,
  minTradesRequired: 5,
};

describe('evaluateAccountStatus — EVALUATION (no terminal condition met)', () => {
  it('stays EVALUATION when profit not yet reached', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 10_500,
        currentDrawdown: 200,
        tradesTaken: 10,
      }),
    ).toBe('EVALUATION');
  });

  it('stays EVALUATION when profit target hit but min trades not reached', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 10_800,
        currentDrawdown: 200,
        tradesTaken: 4, // one short of 5
      }),
    ).toBe('EVALUATION');
  });

  it('stays EVALUATION when min trades met but profit target not hit', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 10_799, // $1 short of target
        currentDrawdown: 200,
        tradesTaken: 10,
      }),
    ).toBe('EVALUATION');
  });
});

describe('evaluateAccountStatus — FUNDED', () => {
  it('FUNDED when profit target exactly met AND min trades reached', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 10_800, // exactly +800 profit
        currentDrawdown: 200,
        tradesTaken: 5,
      }),
    ).toBe('FUNDED');
  });

  it('FUNDED when profit exceeds target and trades exceed minimum', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 12_000,
        currentDrawdown: 100,
        tradesTaken: 20,
      }),
    ).toBe('FUNDED');
  });
});

describe('evaluateAccountStatus — FAILED', () => {
  it('FAILED when currentDrawdown exceeds maxDrawdown', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 9_100,
        currentDrawdown: 1_001, // > 1000
        tradesTaken: 10,
      }),
    ).toBe('FAILED');
  });

  it('FAILED when balance falls below startingBalance − maxDrawdown', () => {
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 8_999, // < 10000 − 1000 = 9000
        currentDrawdown: 500,
        tradesTaken: 10,
      }),
    ).toBe('FAILED');
  });

  it('FAILED at exactly the breach boundary (currentDrawdown === maxDrawdown is fine; > fails)', () => {
    // Equal is NOT a breach
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 9_200,
        currentDrawdown: 1_000, // exactly at limit — not breached
        tradesTaken: 10,
      }),
    ).toBe('EVALUATION');

    // One cent over — breached
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 9_200,
        currentDrawdown: 1_000.01,
        tradesTaken: 10,
      }),
    ).toBe('FAILED');
  });

  it('drawdown breach takes priority over profit target (FAILED beats FUNDED)', () => {
    // Profit is above target AND drawdown is breached simultaneously — FAILED wins
    expect(
      evaluateAccountStatus({
        ...base,
        currentBalance: 10_800,
        currentDrawdown: 1_500, // breached
        tradesTaken: 10,
      }),
    ).toBe('FAILED');
  });
});
