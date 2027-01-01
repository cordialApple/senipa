export const MARKET_CATEGORIES = [
  'RATES',
  'INFLATION',
  'LABOR',
  'CREDIT',
  'EQUITIES',
  'FX',
  'COMMODITIES',
  'OTHER',
] as const;

export type MarketCategory = (typeof MARKET_CATEGORIES)[number];
