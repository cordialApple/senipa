import type { RiskReport } from '@/lib/trading/report';
import type { MarketCategory } from '@/lib/categories';

export interface RiskEvent {
  id: string;
  event_type: 'ORDER_ACCEPTED' | 'ORDER_REJECTED' | 'ACCOUNT_HALTED' | 'ACCOUNT_RESET' | 'MARKET_SETTLED';
  code: string | null;
  detail: string;
  market_title: string | null;
  created_at: string;
  email?: string;
}

export type AccountRisk = RiskReport & { events: RiskEvent[] };
export type AdminAccount = RiskReport & { user_id: string; email: string };

export interface Market {
  id: string;
  title: string;
  description: string;
  category: MarketCategory;
  price: string;
  expires_at: string;
  expired: boolean;
  open_interest_yes: string;
  open_interest_no: string;
}

export interface Trade {
  id: string;
  market_id: string;
  market_title: string;
  category: MarketCategory;
  side: 'YES' | 'NO';
  quantity: string;
  entry_price: string;
  mark_price: string | null;
  exit_price: string | null;
  status: 'OPEN' | 'CLOSED';
  max_loss: string;
  unrealized_pnl: string | null;
  realized_pnl: string | null;
  created_at: string;
  closed_at: string | null;
}
