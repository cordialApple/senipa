'use client';

import { useEffect, useState } from 'react';
import Navbar from '@/components/Navbar';
import { PageSkeleton, ErrorState } from '@/components/Skeleton';

function authHeader() {
  return { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` };
}

interface Position {
  id: string;
  market_id: string;
  market_title: string;
  position_type: 'YES' | 'NO';
  entry_price: string;
  quantity: string;
  status: string;
  unrealized_pnl: number;
  created_at: string;
}

interface TradeHistoryItem {
  id: string;
  market_id: string;
  market_title: string;
  position_type: 'YES' | 'NO';
  entry_price: string;
  quantity: string;
  status: 'OPEN' | 'CLOSED';
  realized_pnl: string | null;
  unrealized_pnl: number | null;
  created_at: string;
  closed_at: string | null;
}

export default function PositionsPage() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [history, setHistory] = useState<TradeHistoryItem[]>([]);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  function loadData() {
    setLoadError(false);
    setLoading(true);
    Promise.all([
      fetch('/api/positions', { headers: authHeader() }).then((r) => {
        if (!r.ok) throw new Error('positions');
        return r.json();
      }),
      fetch('/api/account/trades', { headers: authHeader() }).then((r) => {
        if (!r.ok) throw new Error('trades');
        return r.json();
      }),
    ])
      .then(([pos, hist]) => {
        setPositions(Array.isArray(pos) ? pos : []);
        setHistory(Array.isArray(hist) ? hist : []);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadData();
  }, []);

  async function closePosition(p: Position) {
    if (!window.confirm(`Close your ${p.position_type} position on "${p.market_title}" at the current market price?`)) {
      return;
    }
    setError('');
    setClosingId(p.id);
    const res = await fetch('/api/trade/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader() },
      body: JSON.stringify({ tradeId: p.id }),
    });
    setClosingId(null);

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(typeof body.error === 'string' ? body.error : 'Failed to close position.');
      return;
    }
    loadData();
  }

  const closedTrades = history.filter((t) => t.status === 'CLOSED');

  if (loading) {
    return <PageSkeleton maxWidth="1000px" rows={4} />;
  }

  if (loadError) {
    return (
      <>
        <Navbar />
        <main style={{ padding: '2rem', maxWidth: '1000px', margin: '0 auto' }}>
          <ErrorState onRetry={loadData} message="Couldn't load your positions. Please try again." />
        </main>
      </>
    );
  }

  return (
    <>
      <Navbar />
      <main style={{ padding: '2rem', maxWidth: '1000px', margin: '0 auto', fontFamily: 'monospace' }}>
        <h1 style={pageHeader}>Open Positions</h1>

        {error && <p style={{ fontSize: '0.75rem', color: 'var(--red)', marginBottom: '1rem' }}>{error}</p>}

        {positions.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>No open positions.</p>
        ) : (
          <table style={tableStyle}>
            <thead>
              <tr>
                {['Market', 'Side', 'Entry Price', 'Quantity', 'Unrealized PnL', 'Opened', ''].map((h, i) => (
                  <th key={h || `col-${i}`} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={tdStyle}>{p.market_title}</td>
                  <td style={{ ...tdStyle, color: p.position_type === 'YES' ? 'var(--green)' : 'var(--red)' }}>
                    {p.position_type}
                  </td>
                  <td style={tdStyle}>{Number(p.entry_price).toFixed(4)}</td>
                  <td style={tdStyle}>{Number(p.quantity).toFixed(4)}</td>
                  <td style={{ ...tdStyle, color: p.unrealized_pnl >= 0 ? 'var(--green)' : 'var(--red)' }}>
                    {p.unrealized_pnl >= 0 ? '+' : ''}${p.unrealized_pnl.toFixed(2)}
                  </td>
                  <td style={{ ...tdStyle, color: 'var(--muted)' }}>
                    {new Date(p.created_at).toLocaleString()}
                  </td>
                  <td style={tdStyle}>
                    <button
                      onClick={() => closePosition(p)}
                      disabled={closingId === p.id}
                      style={closeBtnStyle}
                    >
                      {closingId === p.id ? 'Closing…' : 'Close'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h1 style={{ ...pageHeader, marginTop: '3rem' }}>Trade History</h1>

        {closedTrades.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>No closed trades yet.</p>
        ) : (
          <table style={tableStyle}>
            <thead>
              <tr>
                {['Market', 'Side', 'Entry Price', 'Quantity', 'Realized PnL', 'Closed'].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {closedTrades.map((t) => {
                const pnl = Number(t.realized_pnl ?? 0);
                return (
                  <tr key={t.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={tdStyle}>{t.market_title}</td>
                    <td style={{ ...tdStyle, color: t.position_type === 'YES' ? 'var(--green)' : 'var(--red)' }}>
                      {t.position_type}
                    </td>
                    <td style={tdStyle}>{Number(t.entry_price).toFixed(4)}</td>
                    <td style={tdStyle}>{Number(t.quantity).toFixed(4)}</td>
                    <td style={{ ...tdStyle, color: pnl >= 0 ? 'var(--green)' : 'var(--red)' }}>
                      {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                    </td>
                    <td style={{ ...tdStyle, color: 'var(--muted)' }}>
                      {t.closed_at ? new Date(t.closed_at).toLocaleString() : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </main>
    </>
  );
}

const pageHeader: React.CSSProperties = { fontSize: '1rem', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '1.5rem', marginTop: 0 };
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '1px solid var(--border)' };
const tdStyle: React.CSSProperties = { padding: '0.75rem', fontFamily: 'monospace' };
const closeBtnStyle: React.CSSProperties = { background: 'none', border: '1px solid var(--red)', color: 'var(--red)', padding: '0.25rem 0.65rem', borderRadius: '3px', cursor: 'pointer', fontSize: '0.72rem', letterSpacing: '0.06em', fontFamily: 'monospace' };
