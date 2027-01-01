'use client';

import { type FormEvent, useMemo, useState } from 'react';
import { type Column, DataTable } from '@/components/DataTable';
import { eventColumns } from '@/components/eventColumns';
import { Icon } from '@/components/Icon';
import { Badge, Dialog, Loaded, Notice, PageHeader, Refresh, Tabs } from '@/components/ui';
import { useWorkspace } from '@/components/Workspace';
import { MARKET_CATEGORIES } from '@/lib/categories';
import { api, useResource } from '@/lib/client/api';
import { date, money, percentOf, quantity, label, signedMoney, toneOf } from '@/lib/client/format';
import type { AdminAccount, Market, RiskEvent } from '@/lib/client/types';

type Action = { kind: 'create' } | { kind: 'reset' } | { kind: 'mark' | 'settle'; market: Market };

const accountColumns: Column<AdminAccount>[] = [
  { id: 'email', header: 'Account', cell: (a) => a.email, value: (a) => a.email },
  { id: 'status', header: 'Status', cell: (a) => <Badge tone={a.status === 'ACTIVE' ? 'good' : 'critical'}>{label(a.status)}</Badge>, value: (a) => a.status },
  { id: 'equity', header: 'Equity', numeric: true, cell: (a) => money(a.equity), value: (a) => a.equity },
  { id: 'realized', header: 'Realized P&L', numeric: true, cell: (a) => <span className={toneOf(a.realized_pnl)}>{signedMoney(a.realized_pnl)}</span>, value: (a) => a.realized_pnl },
  { id: 'unrealized', header: 'Unrealized P&L', numeric: true, cell: (a) => <span className={toneOf(a.unrealized_pnl)}>{signedMoney(a.unrealized_pnl)}</span>, value: (a) => a.unrealized_pnl },
  { id: 'exposure', header: 'Gross Exposure', numeric: true, cell: (a) => money(a.gross_exposure), value: (a) => a.gross_exposure },
  { id: 'drawdown', header: 'Drawdown Used', numeric: true, cell: (a) => `${percentOf(a.drawdown, a.drawdown_limit).toFixed(0)}%`, value: (a) => percentOf(a.drawdown, a.drawdown_limit) },
];

const auditColumns: Column<RiskEvent>[] = [
  eventColumns[0],
  { id: 'email', header: 'Account', cell: (e) => e.email, value: (e) => e.email ?? null },
  ...eventColumns.slice(1),
];

export default function OperationsPage() {
  const { notify } = useWorkspace();
  const markets = useResource<Market[]>('/api/markets');
  const accounts = useResource<AdminAccount[]>('/api/admin/accounts');
  const events = useResource<RiskEvent[]>('/api/admin/events');
  const [tab, setTab] = useState<'markets' | 'accounts' | 'audit'>('markets');
  const [action, setAction] = useState<Action | null>(null);

  const marketColumns = useMemo<Column<Market>[]>(
    () => [
      { id: 'market', header: 'Market', cell: (m) => <strong className="title">{m.title}</strong>, value: (m) => m.title },
      { id: 'yes', header: 'Yes', numeric: true, cell: (m) => m.price, value: (m) => m.price },
      { id: 'oi', header: 'Open Interest', numeric: true, cell: (m) => `${quantity(m.open_interest_yes)} / ${quantity(m.open_interest_no)}`, value: (m) => Number(m.open_interest_yes) + Number(m.open_interest_no) },
      { id: 'expires', header: 'Expires', nowrap: true, cell: (m) => (m.expired ? <Badge tone="warning">Pending Settlement</Badge> : date(m.expires_at)), value: (m) => m.expires_at },
      {
        id: 'actions', header: '', width: '150px',
        cell: (m) => (
          <span className="row-actions">
            <button className="button small" onClick={() => setAction({ kind: 'mark', market: m })}>Mark</button>
            <button className="button small" onClick={() => setAction({ kind: 'settle', market: m })}>Settle</button>
          </span>
        ),
      },
    ],
    [],
  );

  function done(message: string) {
    setAction(null);
    notify(message);
    for (const resource of [markets, accounts, events]) void resource.refresh();
  }

  return (
    <>
      <PageHeader title="Operations">
        <Refresh resource={tab === 'markets' ? markets : tab === 'accounts' ? accounts : events} />
        <button className="button danger" onClick={() => setAction({ kind: 'reset' })}>Reset Simulation</button>
        <button className="button primary" onClick={() => setAction({ kind: 'create' })}><Icon name="plus" />New Market</button>
      </PageHeader>
      <section className="panel">
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'markets', label: 'Markets', count: markets.data?.length },
          { id: 'accounts', label: 'Accounts', count: accounts.data?.length },
          { id: 'audit', label: 'Audit Log' },
        ]} />
        {tab === 'markets' && (
          <Loaded resource={markets}>
            {(rows) => <DataTable key={tab} name="markets" rows={rows} columns={marketColumns} rowKey={(m) => m.id} initialSort={{ id: 'expires' }} empty={{ title: 'No Active Markets' }} />}
          </Loaded>
        )}
        {tab === 'accounts' && (
          <Loaded resource={accounts}>
            {(rows) => <DataTable key={tab} name="accounts" rows={rows} columns={accountColumns} rowKey={(a) => a.user_id} initialSort={{ id: 'drawdown', descending: true }} empty={{ title: 'No Accounts' }} />}
          </Loaded>
        )}
        {tab === 'audit' && (
          <Loaded resource={events}>
            {(rows) => <DataTable key={tab} name="audit-log" rows={rows} columns={auditColumns} rowKey={(e) => e.id} initialSort={{ id: 'time', descending: true }} empty={{ title: 'No Events' }} />}
          </Loaded>
        )}
      </section>
      {action && <ActionDialog action={action} onClose={() => setAction(null)} onDone={done} />}
    </>
  );
}

const TITLES: Record<Action['kind'], string> = {
  create: 'New Market',
  mark: 'Mark Market',
  settle: 'Settle Market',
  reset: 'Reset Simulation',
};

async function run(action: Action, form: FormData): Promise<string> {
  const text = (name: string) => String(form.get(name) ?? '');
  switch (action.kind) {
    case 'create':
      await api('/api/markets/create', {
        title: text('title'),
        description: text('description'),
        price: text('price'),
        expires_at: new Date(text('expires_at')).toISOString(),
        category: text('category'),
      });
      return 'Market created.';
    case 'mark':
      await api('/api/markets/mark', { market_id: action.market.id, price: text('price') });
      return `Marked at ${text('price')}.`;
    case 'settle': {
      const { trades_settled } = await api<{ trades_settled: number }>('/api/markets/settle', { market_id: action.market.id, outcome: text('outcome') });
      return `Settled ${text('outcome')}. ${trades_settled} ${trades_settled === 1 ? 'trade' : 'trades'} closed.`;
    }
    case 'reset': {
      const { accounts_reset } = await api<{ accounts_reset: number }>('/api/admin/reset', {});
      return `${accounts_reset} ${accounts_reset === 1 ? 'account' : 'accounts'} reset.`;
    }
  }
}

function ActionDialog({ action, onClose, onDone }: { action: Action; onClose: () => void; onDone: (message: string) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      onDone(await run(action, form));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={TITLES[action.kind]} onClose={onClose} variant={action.kind === 'create' ? 'drawer' : 'modal'}>
      <form onSubmit={submit} className="ticket">
        {'market' in action && <p>{action.market.title}</p>}
        {action.kind === 'create' && (
          <>
            <label className="field">Title<input name="title" required maxLength={200} autoFocus /></label>
            <label className="field">Settlement Rule<textarea name="description" required maxLength={1000} rows={3} /></label>
            <label className="field">Opening Price (Yes)<input name="price" required inputMode="decimal" placeholder="0.5000" /></label>
            <label className="field">Expires<input name="expires_at" type="datetime-local" required /></label>
            <label className="field">Category
              <select name="category" defaultValue="RATES">
                {MARKET_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
              </select>
            </label>
          </>
        )}
        {action.kind === 'mark' && (
          <label className="field">Price (Yes)<input name="price" required inputMode="decimal" defaultValue={action.market.price} autoFocus /></label>
        )}
        {action.kind === 'settle' && (
          <>
            <label className="field">Outcome
              <select name="outcome" required defaultValue="" autoFocus>
                <option value="" disabled>Select Outcome</option>
                <option>YES</option>
                <option>NO</option>
              </select>
            </label>
            <p className="muted">Closes all open trades. This cannot be reversed.</p>
          </>
        )}
        {action.kind === 'reset' && (
          <>
            <p>Deletes all trades and restores starting balances. The audit log is retained.</p>
            <label className="field">Type RESET to Confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" /></label>
          </>
        )}
        {error && <Notice tone="critical">{error}</Notice>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className={`button ${action.kind === 'reset' ? 'danger solid' : 'primary'}`} disabled={busy || (action.kind === 'reset' && typed !== 'RESET')}>
            {busy ? 'Working' : TITLES[action.kind].replace('New Market', 'Create Market')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
