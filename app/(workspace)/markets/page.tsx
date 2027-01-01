'use client';

import { useMemo, useState } from 'react';
import { type Column, DataTable } from '@/components/DataTable';
import { OrderTicket } from '@/components/OrderTicket';
import { Badge, Loaded, PageHeader, Panel, Refresh } from '@/components/ui';
import { useWorkspace } from '@/components/Workspace';
import { useResource } from '@/lib/client/api';
import { MARKET_CATEGORIES } from '@/lib/categories';
import { date, money, quantity, label } from '@/lib/client/format';
import type { Market } from '@/lib/client/types';
import { formatScaled4, parseScaled4, PRICE_ONE } from '@/lib/trading/fixed';

const noPrice = (m: Market) => formatScaled4(PRICE_ONE - parseScaled4(m.price));

export default function MarketsPage() {
  const { risk, isAdmin, notify } = useWorkspace();
  const markets = useResource<Market[]>('/api/markets');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const exposures = risk.data?.exposure_by_market;
  const columns = useMemo<Column<Market>[]>(
    () => [
      { id: 'market', header: 'Market', cell: (m) => <strong className="title">{m.title}</strong>, value: (m) => m.title },
      { id: 'category', header: 'Category', cell: (m) => <Badge>{label(m.category)}</Badge>, value: (m) => label(m.category) },
      { id: 'yes', header: 'Yes', numeric: true, cell: (m) => m.price, value: (m) => m.price },
      { id: 'no', header: 'No', numeric: true, cell: noPrice, value: (m) => noPrice(m) },
      { id: 'oi_yes', header: 'Open Interest (Yes)', numeric: true, cell: (m) => quantity(m.open_interest_yes), value: (m) => m.open_interest_yes },
      { id: 'oi_no', header: 'Open Interest (No)', numeric: true, cell: (m) => quantity(m.open_interest_no), value: (m) => m.open_interest_no },
      ...(isAdmin ? [] : [{ id: 'exposure', header: 'Exposure', numeric: true, cell: (m: Market) => money(exposures?.[m.id] ?? '0.00'), value: (m: Market) => exposures?.[m.id] ?? '0.00' }]),
      { id: 'expires', header: 'Expires', nowrap: true, cell: (m) => (m.expired ? <Badge tone="warning">Pending Settlement</Badge> : date(m.expires_at)), value: (m) => m.expires_at },
    ],
    [exposures, isAdmin],
  );
  const market = markets.data?.find((m) => m.id === selected);

  return (
    <>
      <PageHeader title="Markets">
        <Refresh resource={markets} />
      </PageHeader>
      <Panel title="Active Markets" flush>
        <Loaded resource={markets}>
          {(rows) => (
            <DataTable
              name="markets"
              rows={category ? rows.filter((m) => m.category === category) : rows}
              columns={columns}
              rowKey={(m) => m.id}
              initialSort={{ id: 'market' }}
              onRowClick={isAdmin ? undefined : (m) => setSelected(m.id)}
              filters={
                <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                  <option value="">All Categories</option>
                  {MARKET_CATEGORIES.filter((c) => rows.some((m) => m.category === c)).map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              }
              empty={{ title: 'No Active Markets' }}
            />
          )}
        </Loaded>
      </Panel>
      {market && risk.data && (
        <OrderTicket
          market={market}
          risk={risk.data}
          onClose={() => setSelected(null)}
          onFilled={(message) => {
            setSelected(null);
            notify(message);
            void risk.refresh();
            void markets.refresh();
          }}
        />
      )}
    </>
  );
}
