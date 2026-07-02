import { describe, it, expect } from 'vitest';
import { computeVolumeSegments } from '../lib/volumeFlow';

describe('computeVolumeSegments — empty / zero cases', () => {
  it('returns 50/50 when both volumes are zero', () => {
    const result = computeVolumeSegments(0, 0);
    expect(result.yes_pct).toBe(50);
    expect(result.no_pct).toBe(50);
  });

  it('returns 50/50 when yes and no volumes are equal', () => {
    const result = computeVolumeSegments(100, 100);
    expect(result.yes_pct).toBe(50);
    expect(result.no_pct).toBe(50);
  });
});

describe('computeVolumeSegments — clean splits', () => {
  it('returns 100/0 when all volume is YES', () => {
    const result = computeVolumeSegments(500, 0);
    expect(result.yes_pct).toBe(100);
    expect(result.no_pct).toBe(0);
  });

  it('returns 0/100 when all volume is NO', () => {
    const result = computeVolumeSegments(0, 300);
    expect(result.yes_pct).toBe(0);
    expect(result.no_pct).toBe(100);
  });

  it('returns 75/25 for a 3:1 YES-heavy split', () => {
    const result = computeVolumeSegments(750, 250);
    expect(result.yes_pct).toBe(75);
    expect(result.no_pct).toBe(25);
  });

  it('returns 25/75 for a 1:3 NO-heavy split', () => {
    const result = computeVolumeSegments(250, 750);
    expect(result.yes_pct).toBe(25);
    expect(result.no_pct).toBe(75);
  });
});

describe('computeVolumeSegments — rounding invariant', () => {
  it('yes_pct + no_pct is always effectively 100', () => {
    const cases: [number, number][] = [
      [1, 3],
      [2, 7],
      [100, 200],
      [1234, 5678],
      [999, 1],
      [3, 6],
    ];
    for (const [yes, no] of cases) {
      const result = computeVolumeSegments(yes, no);
      expect(result.yes_pct + result.no_pct).toBeCloseTo(100, 5);
    }
  });

  it('yes_pct is within [0, 100]', () => {
    const cases: [number, number][] = [
      [0, 0],
      [0, 1],
      [1, 0],
      [500, 1],
      [1, 500],
    ];
    for (const [yes, no] of cases) {
      const result = computeVolumeSegments(yes, no);
      expect(result.yes_pct).toBeGreaterThanOrEqual(0);
      expect(result.yes_pct).toBeLessThanOrEqual(100);
    }
  });
});
