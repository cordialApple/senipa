/**
 * Fixed-point arithmetic for prices, quantities and money.
 *
 * Values are integers in their smallest unit, so sums are exact and rounding
 * happens only where a price times a quantity becomes cents.
 */

/** Dollars scaled by 100. */
export type Cents = bigint;
/** A price or quantity scaled by 10,000, matching the database columns. */
export type Scaled4 = bigint;

export const PRICE_ONE: Scaled4 = 10_000n;
/** price (1e4) * quantity (1e4) / cents (1e2) */
const PRODUCT_PER_CENT = 1_000_000n;

function parseFixed(input: string | number, scale: number): bigint {
  const text = typeof input === 'number' ? input.toFixed(scale) : input.trim();
  if (typeof input === 'number' && Number(text) !== input) {
    throw new RangeError(`${input} has more than ${scale} decimal places`);
  }
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new RangeError(`"${input}" is not a decimal number`);
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  if (fraction.length > scale) {
    throw new RangeError(`"${input}" has more than ${scale} decimal places`);
  }
  const magnitude = BigInt(match[2] + fraction.padEnd(scale, '0'));
  return match[1] ? -magnitude : magnitude;
}

function formatFixed(value: bigint, scale: number): string {
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0');
  return `${value < 0n ? '-' : ''}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export const parseCents = (input: string | number): Cents => parseFixed(input, 2);
export const parseScaled4 = (input: string | number): Scaled4 => parseFixed(input, 4);
export const formatCents = (value: Cents): string => formatFixed(value, 2);
/** For messages: $12,345.67 */
export const formatUsd = (value: Cents): string =>
  `${value < 0n ? '-' : ''}$${formatCents(value < 0n ? -value : value).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
export const formatSignedUsd = (value: Cents): string => `${value > 0n ? '+' : ''}${formatUsd(value)}`;
export const formatScaled4 = (value: Scaled4): string => formatFixed(value, 4);

/** A quantity without trailing zeros. */
export const formatContracts = (value: Scaled4): string => formatScaled4(value).replace(/\.?0+$/, '');

/** price * quantity in cents, rounded half away from zero. Used for P&L. */
export function notional(price: Scaled4, quantity: Scaled4): Cents {
  const product = price * quantity;
  const half = PRODUCT_PER_CENT / 2n;
  return (product < 0n ? product - half : product + half) / PRODUCT_PER_CENT;
}

/** price * quantity in cents, rounded up. Used for exposure, so limits never understate risk. */
export function notionalCeil(price: Scaled4, quantity: Scaled4): Cents {
  return (price * quantity + PRODUCT_PER_CENT - 1n) / PRODUCT_PER_CENT;
}

/** Basis points of an amount, rounded down. Negative amounts give zero. */
export function bpsOf(amount: Cents, bps: bigint): Cents {
  return amount <= 0n ? 0n : (amount * bps) / 10_000n;
}
