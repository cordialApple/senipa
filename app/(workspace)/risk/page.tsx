'use client';

import { DataTable } from '@/components/DataTable';
import { eventColumns } from '@/components/eventColumns';
import { Badge, Empty, Loaded, Meter, PageHeader, Panel, Refresh } from '@/components/ui';
import { useWorkspace } from '@/components/Workspace';
import { useResource } from '@/lib/client/api';
import { money } from '@/lib/client/format';
import type { Trade } from '@/lib/client/types';

export default function RiskPage() {
  const { risk } = useWorkspace();
  const trades = useResource<Trade[]>('/api/trades');
  const titles = new Map(trades.data?.map((t) => [t.market_id, t.market_title]));

  return (
    <>
      <PageHeader title="Risk">
        <Refresh resource={risk} />
      </PageHeader>
      <Loaded resource={risk}>
        {(r) => {
          const exposures = Object.entries(r.exposure_by_market).sort((a, b) => Number(b[1]) - Number(a[1]));
          return (
            <>
              <div className="split even">
                <Panel title="Account Limits" note={<Badge tone={r.status === 'ACTIVE' ? 'good' : 'critical'}>{r.status === 'ACTIVE' ? 'Active' : 'Halted'}</Badge>}>
                  <div className="stack">
                    <Meter label="Drawdown" value={r.drawdown} limit={r.drawdown_limit} caption={`${money(r.drawdown)} of ${money(r.drawdown_limit)}`} />
                    <Meter label="Gross Exposure" value={r.gross_exposure} limit={r.gross_limit} caption={`${money(r.gross_exposure)} of ${money(r.gross_limit)}`} />
                  </div>
                </Panel>
                <Panel title="Exposure by Market" note={`Limit ${money(r.market_limit)} per Market`}>
                  {exposures.length ? (
                    <div className="stack">
                      {exposures.map(([id, value]) => <Meter key={id} label={titles.get(id) ?? 'Market'} value={value} limit={r.market_limit} caption={money(value)} />)}
                    </div>
                  ) : <Empty title="No Open Exposure" />}
                </Panel>
              </div>
              <Panel title="Decision Log" note="Last 25 Events" flush>
                <DataTable name="risk-events" rows={r.events} columns={eventColumns} rowKey={(e) => e.id} initialSort={{ id: 'time', descending: true }} empty={{ title: 'No Events' }} />
              </Panel>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
