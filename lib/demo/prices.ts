/**
 * Price model for a contract that settles on a scheduled release.
 *
 * The result is the sign of a random walk that ends at the release. The price is
 * the probability, given the walk so far, that it ends above zero. Two things
 * follow: a contract priced at 0.44 settles YES 44% of the time, and prices move
 * more as the release approaches.
 */

/** Share of the uncertainty that only the release itself resolves. */
const RELEASE_SHARE = 0.35;

export interface Walk {
  value: number;
  tick: number;
  releaseTick: number;
}

/** Standard normal CDF (Abramowitz and Stegun 26.2.17, error below 1e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    Math.exp((-z * z) / 2) *
    0.3989422804014327 *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

export function normalQuantile(p: number): number {
  let [low, high] = [-8, 8];
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (normalCdf(mid) < p) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export const startWalk = (price: number, releaseTick: number): Walk => ({ value: normalQuantile(price), tick: 0, releaseTick });

export function stepWalk(walk: Walk, normal: number): Walk {
  const variance = (1 - RELEASE_SHARE) / walk.releaseTick;
  return { ...walk, value: walk.value + normal * Math.sqrt(variance), tick: walk.tick + 1 };
}

export function walkPrice(walk: Walk): number {
  const elapsed = walk.tick / walk.releaseTick;
  return normalCdf(walk.value / Math.sqrt(RELEASE_SHARE + (1 - RELEASE_SHARE) * (1 - elapsed)));
}

/** Final value of the walk. Above zero settles YES. */
export const releaseWalk = (walk: Walk, normal: number): number => walk.value + normal * Math.sqrt(RELEASE_SHARE);

/** Mulberry32. Returns a uniform value in [0, 1) and the next state, so sessions can be replayed from a seed. */
export function nextUniform(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4_294_967_296, next];
}

export function nextNormal(state: number): [number, number] {
  const [u, afterU] = nextUniform(state);
  const [v, afterV] = nextUniform(afterU);
  return [Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v), afterV];
}
