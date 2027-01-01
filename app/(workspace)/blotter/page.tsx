'use client';

import { useMemo, useState } from 'react';
import { type Column, DataTable } from '@/components/DataTable';
import { tradeColumns as c } from '@/components/tradeColumns';
import { Dialog, Loaded, Notice, PageHeader, Refresh, Tabs } from '@/components/ui';
import { useWorkspace } from '@/components/Workspace';
import { api, useResource } from '@/lib/client/api';
import { quantity, signedMoney, toneOf } from '@/lib/client/format';
import type { Trade } from '@/lib/client/types';

export default function BlotterPage() {
  const { risk, notify } = useWorkspace();
  const trades = useResource<Trade[]>('/api/trades');
  const [tab, setTab] = useState<Trade['status']>('OPEN');
  const [closing, setClosing] = useState<Trade | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const columns = useMemo<Record<Trade['status'], Column<Trade>[]>>(
    () => ({
      OPEN: [
        c.market, c.side, c.quantity, c.entry, c.mark, c.maxLoss, c.unrealized, c.opened,
        { id: 'action', header: '', width: '70px', cell: (t) => <button className="button small" onClick={() => { setError(''); setClosing(t); }}>Close</button> },
      ],
      CLOSED: [c.market, c.side, c.quantity, c.entry, c.exit, c.realized, c.opened, c.closed],
    }),
    [],
  );

  async function confirmClose(trade: Trade) {
    setBusy(true);
    setError('');
    try {
      const closed = await api<{ realized_pnl: string }>('/api/positions/close', { trade_id: trade.id });
      setClosing(null);
      notify(`Position closed. Realized P&L ${signedMoney(closed.realized_pnl)}.`);
      void trades.refresh();
      void risk.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Blotter">
        <Refresh resource={trades} />
      </PageHeader>
      <Loaded resource={trades}>
        {(rows) => {
          const shown = rows.filter((t) => t.status === tab);
          return (
            <section className="panel">
              <Tabs value={tab} onChange={setTab} tabs={[
                { id: 'OPEN', label: 'Open', count: rows.filter((t) => t.status === 'OPEN').length },
                { id: 'CLOSED', label: 'Closed', count: rows.filter((t) => t.status === 'CLOSED').length },
              ]} />
              <DataTable
                key={tab}
                name={`blotter-${tab.toLowerCase()}`}
                rows={shown}
                columns={columns[tab]}
                rowKey={(t) => t.id}
                initialSort={{ id: tab === 'OPEN' ? 'opened' : 'closed', descending: true }}
                empty={tab === 'OPEN' ? { title: 'No Open Positions' } : { title: 'No Closed Trades' }}
              />
            </section>
          );
        }}
      </Loaded>
      {closing && (
        <Dialog title="Close Position" onClose={() => setClosing(null)}>
          <p>{closing.market_title}</p>
          <dl className="facts num">
            <div><dt>Position</dt><dd>{quantity(closing.quantity)} {closing.side}</dd></div>
            <div><dt>Entry</dt><dd>{closing.entry_price}</dd></div>
            <div><dt>Mark</dt><dd>{closing.mark_price}</dd></div>
            <div><dt>Estimated P&L</dt><dd className={toneOf(closing.unrealized_pnl ?? '0')}>{signedMoney(closing.unrealized_pnl ?? '0.00')}</dd></div>
          </dl>
          {error && <Notice tone="critical">{error}</Notice>}
          <div className="dialog-actions">
            <button className="button" onClick={() => setClosing(null)}>Cancel</button>
            <button className="button primary" disabled={busy} onClick={() => void confirmClose(closing)}>{busy ? 'Closing' : 'Close Position'}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
