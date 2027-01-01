import { dateTime, label } from '@/lib/client/format';
import type { RiskEvent } from '@/lib/client/types';
import type { Column } from './DataTable';
import { Badge, type Tone } from './ui';

const TONE: Record<RiskEvent['event_type'], Tone> = {
  ORDER_ACCEPTED: 'good',
  ORDER_REJECTED: 'warning',
  ACCOUNT_HALTED: 'critical',
  ACCOUNT_RESET: 'neutral',
  MARKET_SETTLED: 'info',
};

export const eventColumns: Column<RiskEvent>[] = [
  { id: 'time', header: 'Time', nowrap: true, width: '130px', cell: (e) => dateTime(e.created_at), value: (e) => e.created_at },
  { id: 'event', header: 'Event', width: '150px', cell: (e) => <Badge tone={TONE[e.event_type]}>{label(e.event_type)}</Badge>, value: (e) => label(e.event_type) },
  { id: 'rule', header: 'Rule', width: '140px', cell: (e) => (e.code ? label(e.code) : ''), value: (e) => (e.code ? label(e.code) : null) },
  { id: 'market', header: 'Market', cell: (e) => e.market_title, value: (e) => e.market_title },
  { id: 'detail', header: 'Detail', cell: (e) => e.detail, value: (e) => e.detail },
];
