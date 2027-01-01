'use client';

import Link from 'next/link';
import { DataTable } from '@/components/DataTable';
import { LineChart } from '@/components/LineChart';
import { tradeColumns as c } from '@/components/tradeColumns';
import { Empty, Loaded, Meter, PageHeader, Panel, Refresh, Stat } from '@/components/ui';
import { useWorkspace } from '@/components/Workspace';
import { useResource } from '@/lib/client/api';
import { dateTime, money, signedMoney, toneOf } from '@/lib/client/format';
import type { Trade } from '@/lib/client/types';

const columns = [c.market, c.side, c.quantity, c.entry, c.mark, c.maxLoss, c.unrealized];

function balanceHistory(startingBalance: string, trades: Trade[]) {
  const closed = trades
    .filter((t) => t.closed_at && t.realized_pnl)
    .sort((a, b) => a.closed_at!.localeCompare(b.closed_at!));
  if (closed.length === 0) return [];
  // Sum in cents so the plotted balance matches the ledger.
  let cents = Math.round(Number(startingBalance) * 100);
  const firstOpen = Math.min(...closed.map((t) => Date.parse(t.created_at)));
  return [
    { at: firstOpen, value: cents / 100 },
    ...closed.map((t) => {
      cents += Math.round(Number(t.realized_pnl) * 100);
      return { at: Date.parse(t.closed_at!), value: cents / 100 };
    }),
  ];
}

export default function PortfolioPage() {
  const { risk } = useWorkspace();
  const trades = useResource<Trade[]>('/api/trades');

  return (
    <>
      <PageHeader title="Portfolio">
        <Refresh resource={risk} />
        <Link className="button primary" href="/markets">New Order</Link>
      </PageHeader>
      <Loaded resource={risk}>
        {(r) => (
          <>
            <div className="stats">
              <Stat label="Equity" value={money(r.equity)} detail={`High-Water Mark ${money(r.high_water_mark)}`} />
              <Stat label="Unrealized P&L" value={signedMoney(r.unrealized_pnl)} tone={toneOf(r.unrealized_pnl)} detail={`${r.open_positions} Open`} />
              <Stat label="Realized P&L" value={signedMoney(r.realized_pnl)} tone={toneOf(r.realized_pnl)} detail={`Cash ${money(r.cash_balance)}`} />
              <Stat label="Gross Exposure" value={money(r.gross_exposure)} detail={`Limit ${money(r.gross_limit)}`} />
            </div>
            <div className="split">
              <Panel title="Realized Balance">
                <Loaded resource={trades}>
                  {(rows) => {
                    const points = balanceHistory(r.starting_balance, rows);
                    return points.length ? <LineChart step points={points} label="Realized balance" formatValue={(v) => money(v.toFixed(Number.isInteger(v) ? 0 : 2))} formatAt={(at) => dateTime(new Date(at).toISOString())} /> : <Empty title="No Closed Trades" />;
                  }}
                </Loaded>
              </Panel>
              <Panel title="Limits" note={<Link href="/risk">View Risk</Link>}>
                <div className="stack">
                  <Meter label="Drawdown" value={r.drawdown} limit={r.drawdown_limit} caption={`${money(r.drawdown)} of ${money(r.drawdown_limit)}`} />
                  <Meter label="Gross Exposure" value={r.gross_exposure} limit={r.gross_limit} caption={`${money(r.gross_exposure)} of ${money(r.gross_limit)}`} />
                </div>
              </Panel>
            </div>
          </>
        )}
      </Loaded>
      <Panel title="Open Positions" note={<Link href="/blotter">View Blotter</Link>} flush>
        <Loaded resource={trades}>
          {(rows) => (
            <DataTable name="positions" toolbar={false} rows={rows.filter((t) => t.status === 'OPEN')} columns={columns} rowKey={(t) => t.id} initialSort={{ id: 'max_loss', descending: true }} empty={{ title: 'No Open Positions' }} />
          )}
        </Loaded>
      </Panel>
    </>
  );
}
