/** Formatting works on the decimal strings from the API, so no value passes through a float. */
function group(value: string): { negative: boolean; text: string } {
  const negative = value.startsWith('-');
  const [whole, fraction] = value.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return { negative, text: fraction ? `${grouped}.${fraction}` : grouped };
}

export function money(value: string): string {
  const { negative, text } = group(value);
  return `${negative ? '-' : ''}$${text}`;
}

export function signedMoney(value: string): string {
  return Number(value) > 0 ? `+${money(value)}` : money(value);
}

/** Contracts, without trailing zeros. */
export function quantity(value: string): string {
  return group(value.replace(/\.?0+$/, (zeros) => (value.includes('.') ? '' : zeros))).text;
}

export const toneOf = (value: string): 'positive' | 'negative' | '' =>
  Number(value) > 0 ? 'positive' : Number(value) < 0 ? 'negative' : '';

export const percentOf = (value: string, limit: string): number =>
  Number(limit) > 0 ? (Number(value) / Number(limit)) * 100 : Number(value) > 0 ? 100 : 0;

export const dateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

export const date = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** ORDER_REJECTED becomes Order Rejected. */
export const label = (code: string): string =>
  code === 'FX' ? code : code.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
