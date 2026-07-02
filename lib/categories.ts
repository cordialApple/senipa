// Canonical market-category list, kept in sync with the `market_category`
// pgEnum in db/schema.ts. Shared by the admin create form, the markets page
// chips, and the predictor-stats API so the values never drift.
export const MARKET_CATEGORIES = [
  'POLITICS',
  'SPORTS',
  'CRYPTO',
  'FINANCE',
  'ENTERTAINMENT',
  'SCIENCE',
  'OTHER',
] as const;

export type MarketCategory = (typeof MARKET_CATEGORIES)[number];
