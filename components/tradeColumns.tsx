import { dateTime, quantity, money, signedMoney, toneOf } from '@/lib/client/format';
import type { Trade } from '@/lib/client/types';
import type { Column } from './DataTable';

const pnlCell = (value: string | null) => (value === null ? '' : <span className={toneOf(value)}>{signedMoney(value)}</span>);

export const tradeColumns = {
  market: { id: 'market', header: 'Market', cell: (t) => t.market_title, value: (t) => t.market_title },
  side: { id: 'side', header: 'Side', cell: (t) => <span className={`side ${t.side}`}>{t.side}</span>, value: (t) => t.side },
  quantity: { id: 'quantity', header: 'Quantity', numeric: true, cell: (t) => quantity(t.quantity), value: (t) => t.quantity },
  entry: { id: 'entry', header: 'Entry', numeric: true, cell: (t) => t.entry_price, value: (t) => t.entry_price },
  mark: { id: 'mark', header: 'Mark', numeric: true, cell: (t) => t.mark_price, value: (t) => t.mark_price },
  exit: { id: 'exit', header: 'Exit', numeric: true, cell: (t) => t.exit_price, value: (t) => t.exit_price },
  maxLoss: { id: 'max_loss', header: 'Max Loss', numeric: true, cell: (t) => money(t.max_loss), value: (t) => t.max_loss },
  unrealized: { id: 'unrealized', header: 'Unrealized P&L', numeric: true, cell: (t) => pnlCell(t.unrealized_pnl), value: (t) => t.unrealized_pnl },
  realized: { id: 'realized', header: 'Realized P&L', numeric: true, cell: (t) => pnlCell(t.realized_pnl), value: (t) => t.realized_pnl },
  opened: { id: 'opened', header: 'Opened', nowrap: true, cell: (t) => dateTime(t.created_at), value: (t) => t.created_at },
  closed: { id: 'closed', header: 'Closed', nowrap: true, cell: (t) => (t.closed_at ? dateTime(t.closed_at) : ''), value: (t) => t.closed_at },
} satisfies Record<string, Column<Trade>>;
