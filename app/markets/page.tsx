'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import { computeVolumeSegments } from '@/lib/volumeFlow';
import { MARKET_CATEGORIES, type MarketCategory } from '@/lib/categories';
import Skeleton, { ErrorState } from '@/components/Skeleton';

function authHeader() {
  return { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` };
}

interface Market {
  id: string;
  title: string;
  description: string;
  current_price: string;
  expiration_date: string;
  category: string;
  market_status: string;
  // Model and bankroll guidance attached by /api/markets.
  bet_buddy: {
    fair_prob_yes: number;
    market_prob_yes: number;
    edge_yes: number;
    edge_no: number;
    confidence: number;
    recommendation: 'LEAN_YES' | 'LEAN_NO' | 'PASS';
    suggestions: Array<{
      side: 'YES' | 'NO';
      recommended_fraction: number;
      recommended_position_value: number;
      recommended_quantity: number;
    }>;
  };
}

interface ModalState {
  market: Market;
  side: 'YES' | 'NO';
}

interface RecentTrade {
  trader_tag: string;
  position_type: 'YES' | 'NO';
  quantity: string;
  entry_price: string;
  created_at: string;
}

interface MarketVolume {
  yes_volume: number;
  no_volume: number;
}

interface ModalActivity extends MarketVolume {
  recent_trades: RecentTrade[];
}

// Maps marketId → { yes_volume, no_volume } for bar rendering.
type BatchVolumeMap = Record<string, MarketVolume>;

/** Format a UTC ISO timestamp as a human-readable relative time. */
function relativeTime(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export default function MarketsPage() {
  const router = useRouter();
  const [markets, setMarkets] = useState<Market[]>([]);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [quantity, setQuantity] = useState('');
  const [balance, setBalance] = useState<number>(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Category filter — null means "All".
  const [selectedCategory, setSelectedCategory] = useState<MarketCategory | null>(null);

  // Activity feed state
  const [volumeData, setVolumeData] = useState<BatchVolumeMap>({});
  const [modalActivity, setModalActivity] = useState<ModalActivity | null>(null);

  // Stable ref for the current modal market id so the interval callback
  // always reads the latest value without needing to re-register.
  const modalMarketIdRef = useRef<string | null>(null);

  function loadData() {
    setLoadError(false);
    setLoading(true);
    Promise.all([
      fetch('/api/markets', { headers: authHeader() }).then((r) => {
        if (!r.ok) throw new Error('markets');
        return r.json();
      }),
      fetch('/api/account', { headers: authHeader() }).then((r) => {
        if (!r.ok) throw new Error('account');
        return r.json();
      }),
    ])
      .then(([mkts, acc]) => {
        setMarkets(Array.isArray(mkts) ? mkts : []);
        setBalance(Number(acc?.current_balance ?? 0));
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadData();
  }, []);

  // Read initial category from URL on mount (avoids useSearchParams/Suspense).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get('category');
    if (cat && (MARKET_CATEGORIES as readonly string[]).includes(cat)) {
      setSelectedCategory(cat as MarketCategory);
    }
  }, []);

  // Keep URL in sync whenever the filter changes.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (selectedCategory) {
      params.set('category', selectedCategory);
    } else {
      params.delete('category');
    }
    const qs = params.toString();
    router.replace(qs ? `?${qs}` : window.location.pathname, { scroll: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory]);

  // ── Batch volume polling (all cards) ─────────────────────────────────────
  // Fires as soon as we have at least one market; re-registers if the market
  // list grows (covers the initial load race).
  useEffect(() => {
    if (markets.length === 0) return;

    function pollBatch() {
      fetch('/api/markets/activity', { headers: authHeader() })
        .then((r) => r.json())
        .then((data: BatchVolumeMap) => setVolumeData(data))
        .catch(() => {/* silent — stale data is fine */});
    }

    pollBatch();
    const id = setInterval(pollBatch, 5_000);
    return () => clearInterval(id);
  }, [markets.length]);

  // ── Per-market activity polling (modal ticker) ────────────────────────────
  // Keeps a ref in sync with the modal so the interval body always reads the
  // latest market id without being torn down on every modal state change.
  useEffect(() => {
    modalMarketIdRef.current = modal?.market.id ?? null;
  });

  useEffect(() => {
    if (!modal) {
      setModalActivity(null);
      return;
    }

    function pollActivity() {
      const mid = modalMarketIdRef.current;
      if (!mid) return;
      fetch(`/api/markets/activity?marketId=${mid}`, { headers: authHeader() })
        .then((r) => r.json())
        .then((data: ModalActivity) => setModalActivity(data))
        .catch(() => {});
    }

    pollActivity();
    const id = setInterval(pollActivity, 5_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal?.market.id]);

  function openModal(market: Market, side: 'YES' | 'NO') {
    setModal({ market, side });
    setQuantity('');
    setError('');
  }

  function closeModal() {
    setModal(null);
    setError('');
  }

  async function submitTrade() {
    if (!modal) return;
    const qty = Number(quantity);
    if (!qty || qty <= 0) { setError('Enter a valid quantity.'); return; }

    const positionValue = qty * Number(modal.market.current_price);
    if (positionValue > 0.2 * balance) {
      setError(`Position size $${positionValue.toFixed(2)} exceeds 20% of balance ($${(0.2 * balance).toFixed(2)}).`);
      return;
    }

    setSubmitting(true);
    const res = await fetch('/api/trade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader() },
      body: JSON.stringify({ marketId: modal.market.id, position_type: modal.side, quantity: qty }),
    });
    setSubmitting(false);

    if (!res.ok) {
      const body = await res.json();
      setError(body.error ?? 'Trade failed.');
      return;
    }
    closeModal();
  }

  // Returns the sizing suggestion for the currently selected modal side.
  const selectedSuggestion = modal
    ? modal.market.bet_buddy.suggestions.find((s) => s.side === modal.side)
    : null;

  // Build category counts from the full (unfiltered) fetched list.
  const categoryCounts = markets.reduce<Record<string, number>>((acc, m) => {
    acc[m.category] = (acc[m.category] ?? 0) + 1;
    return acc;
  }, {});

  // Only show chips for categories that actually have markets.
  const activeCategories = MARKET_CATEGORIES.filter((c) => (categoryCounts[c] ?? 0) > 0);

  // Apply the selected filter for display (polling is unaffected).
  const visibleMarkets = selectedCategory
    ? markets.filter((m) => m.category === selectedCategory)
    : markets;

  return (
    <>
      {/* Keyframe for newest-trade row entrance animation */}
      <style>{`
        @keyframes fadeSlideIn {
          from { opacity: 0; transform: translateY(-4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <Navbar />
      <main style={{ padding: '2rem', maxWidth: '1200px', margin: '0 auto', fontFamily: 'monospace' }}>
        <h1 style={pageHeader}>Markets</h1>

        {loadError && (
          <ErrorState onRetry={loadData} message="Couldn't load markets. Please try again." />
        )}

        {loading && !loadError && (
          <div>
            <Skeleton width="240px" height="1.6rem" style={{ marginBottom: '1.25rem' }} />
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height="56px" style={{ marginBottom: '0.5rem' }} />
            ))}
          </div>
        )}

        {!loading && !loadError && (
        <>
        {/* ── Category filter bar ──────────────────────────────────────── */}
        {activeCategories.length > 0 && (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
            <button
              onClick={() => setSelectedCategory(null)}
              style={filterChipStyle(selectedCategory === null)}
            >
              All ({markets.length})
            </button>
            {activeCategories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat === selectedCategory ? null : cat)}
                style={filterChipStyle(selectedCategory === cat)}
              >
                {cat.charAt(0) + cat.slice(1).toLowerCase()} ({categoryCounts[cat]})
              </button>
            ))}
          </div>
        )}

        <table style={tableStyle}>
          <thead>
            <tr>
              {['Title', 'Description', 'Price', 'Buddy', 'Volume Flow', 'Expiry', ''].map((h) => (
                <th key={h} style={thStyle}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleMarkets.length === 0 && markets.length > 0 && (
              <tr>
                <td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--muted)', padding: '2rem' }}>
                  No active markets in this category.
                </td>
              </tr>
            )}
            {visibleMarkets.map((m) => {
              const mv = volumeData[m.id];
              const { yes_pct, no_pct } = computeVolumeSegments(
                mv?.yes_volume ?? 0,
                mv?.no_volume ?? 0,
              );
              return (
                <tr key={m.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={tdStyle}>
                    <div>{m.title}</div>
                    <span style={categoryChipStyle}>{m.category}</span>
                  </td>
                  <td style={{ ...tdStyle, color: 'var(--muted)', maxWidth: '280px' }}>{m.description}</td>
                  <td style={{ ...tdStyle, color: 'var(--accent)' }}>{Number(m.current_price).toFixed(4)}</td>
                  <td style={{ ...tdStyle, minWidth: '180px' }}>
                    <div style={{ fontSize: '0.7rem', color: buddyColor(m.bet_buddy.recommendation), fontWeight: 700 }}>
                      {m.bet_buddy.recommendation}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--muted)', marginTop: '0.2rem' }}>
                      Edge(YES): {(m.bet_buddy.edge_yes * 100).toFixed(2)}%
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                      Conf: {(m.bet_buddy.confidence * 100).toFixed(0)}%
                    </div>
                  </td>

                  {/* ── Tug-of-war volume bar ─────────────────────────── */}
                  <td style={{ ...tdStyle, minWidth: '130px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.6rem', marginBottom: '3px' }}>
                      <span style={{ color: 'var(--green)' }}>{yes_pct.toFixed(1)}%</span>
                      <span style={{ color: 'var(--red)' }}>{no_pct.toFixed(1)}%</span>
                    </div>
                    <div style={{
                      display: 'flex',
                      height: '6px',
                      borderRadius: '3px',
                      overflow: 'hidden',
                      background: 'var(--red)',
                      width: '120px',
                    }}>
                      <div style={{
                        width: `${yes_pct}%`,
                        background: 'var(--green)',
                        transition: 'width 0.5s ease-out',
                        flexShrink: 0,
                      }} />
                    </div>
                    <div style={{ fontSize: '0.58rem', color: 'var(--muted)', marginTop: '3px', display: 'flex', justifyContent: 'space-between', width: '120px' }}>
                      <span>YES</span>
                      <span>NO</span>
                    </div>
                  </td>

                  <td style={{ ...tdStyle, color: 'var(--muted)' }}>{new Date(m.expiration_date).toLocaleDateString()}</td>
                  <td style={{ ...tdStyle, display: 'flex', gap: '0.5rem' }}>
                    <ActionBtn color="var(--green)" onClick={() => openModal(m, 'YES')}>YES</ActionBtn>
                    <ActionBtn color="var(--red)" onClick={() => openModal(m, 'NO')}>NO</ActionBtn>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </>
        )}

        {modal && (
          <div style={overlayStyle} onClick={closeModal}>
            <div style={modalStyle} onClick={(e) => e.stopPropagation()}>
              <h2 style={{ fontSize: '0.85rem', marginBottom: '0.25rem', marginTop: 0 }}>{modal.market.title}</h2>
              <p style={{ fontSize: '0.75rem', color: 'var(--muted)', marginBottom: '1.25rem', marginTop: 0 }}>
                Opening <strong style={{ color: modal.side === 'YES' ? 'var(--green)' : 'var(--red)' }}>{modal.side}</strong> at{' '}
                <strong>{Number(modal.market.current_price).toFixed(4)}</strong>
              </p>

              <div style={{ ...hintCardStyle, marginBottom: '0.85rem' }}>
                <div style={{ fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Bet Buddy
                </div>
                <div style={{ marginTop: '0.25rem', fontSize: '0.76rem', color: buddyColor(modal.market.bet_buddy.recommendation), fontWeight: 700 }}>
                  {modal.market.bet_buddy.recommendation}
                </div>
                <div style={{ marginTop: '0.2rem', fontSize: '0.72rem', color: 'var(--muted)' }}>
                  Fair YES: {(modal.market.bet_buddy.fair_prob_yes * 100).toFixed(2)}% | Market YES: {(modal.market.bet_buddy.market_prob_yes * 100).toFixed(2)}%
                </div>
                <div style={{ marginTop: '0.2rem', fontSize: '0.72rem', color: 'var(--muted)' }}>
                  Edge({modal.side}): {(((modal.side === 'YES' ? modal.market.bet_buddy.edge_yes : modal.market.bet_buddy.edge_no)) * 100).toFixed(2)}% | Confidence: {(modal.market.bet_buddy.confidence * 100).toFixed(0)}%
                </div>
                {selectedSuggestion && (
                  <div style={{ marginTop: '0.35rem', fontSize: '0.72rem', color: 'var(--muted)' }}>
                    Suggested: ${selectedSuggestion.recommended_position_value.toFixed(2)} ({(selectedSuggestion.recommended_fraction * 100).toFixed(2)}%) ≈ qty {selectedSuggestion.recommended_quantity.toFixed(4)}
                  </div>
                )}
              </div>

              {/* ── Volume bar (modal) ──────────────────────────────────── */}
              {modalActivity && (() => {
                const { yes_pct, no_pct } = computeVolumeSegments(
                  modalActivity.yes_volume,
                  modalActivity.no_volume,
                );
                return (
                  <div style={{ ...hintCardStyle, marginBottom: '0.85rem' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.4rem' }}>
                      Volume Flow
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.64rem', marginBottom: '4px' }}>
                      <span style={{ color: 'var(--green)' }}>YES {yes_pct.toFixed(1)}%</span>
                      <span style={{ color: 'var(--red)' }}>NO {no_pct.toFixed(1)}%</span>
                    </div>
                    <div style={{ display: 'flex', height: '7px', borderRadius: '4px', overflow: 'hidden', background: 'var(--red)' }}>
                      <div style={{ width: `${yes_pct}%`, background: 'var(--green)', transition: 'width 0.5s ease-out', flexShrink: 0 }} />
                    </div>
                  </div>
                );
              })()}

              {/* ── Recent trades ticker ────────────────────────────────── */}
              {modalActivity && modalActivity.recent_trades.length > 0 && (
                <div style={{ ...hintCardStyle, marginBottom: '0.85rem' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.4rem' }}>
                    Recent Trades
                  </div>
                  <div style={{ maxHeight: '160px', overflowY: 'auto' }}>
                    {modalActivity.recent_trades.map((t, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '2.5rem 5rem 1fr auto',
                          gap: '0.4rem',
                          alignItems: 'center',
                          padding: '0.22rem 0',
                          borderBottom: i < modalActivity.recent_trades.length - 1
                            ? '1px solid var(--border)'
                            : 'none',
                          animation: i === 0 ? 'fadeSlideIn 0.3s ease' : 'none',
                        }}
                      >
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          color: t.position_type === 'YES' ? 'var(--green)' : 'var(--red)',
                        }}>
                          {t.position_type}
                        </span>
                        <span style={{ fontSize: '0.65rem', color: 'var(--muted)' }}>{t.trader_tag}</span>
                        <span style={{ fontSize: '0.65rem' }}>
                          ×{Number(t.quantity).toFixed(2)} @ {Number(t.entry_price).toFixed(4)}
                        </span>
                        <span style={{ fontSize: '0.63rem', color: 'var(--muted)', textAlign: 'right' }}>
                          {relativeTime(t.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <label style={labelStyle}>Quantity</label>
              <input
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                style={inputStyle}
                autoFocus
              />
              {selectedSuggestion && (
                <button
                  type="button"
                  onClick={() => setQuantity(String(selectedSuggestion.recommended_quantity))}
                  style={{ ...quickFillBtnStyle, marginTop: '0.55rem' }}
                >
                  Use Suggested Quantity
                </button>
              )}
              {quantity && Number(quantity) > 0 && (
                <p style={{ fontSize: '0.7rem', color: 'var(--muted)', marginTop: '0.4rem' }}>
                  Position value: ${(Number(quantity) * Number(modal.market.current_price)).toFixed(2)}
                  {' '}/ 20% limit: ${(0.2 * balance).toFixed(2)}
                </p>
              )}
              {error && <p style={{ fontSize: '0.75rem', color: 'var(--red)', marginTop: '0.5rem' }}>{error}</p>}

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button onClick={submitTrade} disabled={submitting} style={{
                  ...btnBase,
                  background: modal.side === 'YES' ? 'var(--green)' : 'var(--red)',
                  color: '#000',
                  flex: 1,
                }}>
                  {submitting ? 'Submitting…' : `Open ${modal.side}`}
                </button>
                <button onClick={closeModal} style={{ ...btnBase, border: '1px solid var(--border)' }}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}

function ActionBtn({ children, color, onClick }: { children: string; color: string; onClick: () => void }) {
  return (
    <button onClick={onClick} style={{
      background: 'none',
      border: `1px solid ${color}`,
      color,
      padding: '0.25rem 0.65rem',
      borderRadius: '3px',
      cursor: 'pointer',
      fontSize: '0.72rem',
      letterSpacing: '0.06em',
      fontFamily: 'monospace',
    }}>
      {children}
    </button>
  );
}

const pageHeader: React.CSSProperties = { fontSize: '1rem', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '1.5rem', marginTop: 0 };
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '1px solid var(--border)' };
const tdStyle: React.CSSProperties = { padding: '0.75rem', fontFamily: 'monospace', verticalAlign: 'middle' };
const labelStyle: React.CSSProperties = { fontSize: '0.7rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'block', marginBottom: '0.4rem' };
const inputStyle: React.CSSProperties = { width: '100%', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', padding: '0.5rem 0.75rem', borderRadius: '4px', fontFamily: 'monospace', fontSize: '0.85rem', boxSizing: 'border-box' };
const btnBase: React.CSSProperties = { padding: '0.55rem 1rem', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.78rem', fontFamily: 'monospace', letterSpacing: '0.06em', fontWeight: 600 };
const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 };
const modalStyle: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '8px', padding: '2rem', width: '420px', maxWidth: '90vw', maxHeight: '90vh', overflowY: 'auto' };
const hintCardStyle: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: '6px', padding: '0.6rem 0.7rem', background: 'rgba(255,255,255,0.01)' };
const categoryChipStyle: React.CSSProperties = { display: 'inline-block', marginTop: '0.35rem', fontSize: '0.58rem', padding: '0.1rem 0.4rem', borderRadius: '3px', background: 'var(--accent)22', color: 'var(--accent)', border: '1px solid var(--accent)44', letterSpacing: '0.08em' };
const quickFillBtnStyle: React.CSSProperties = { background: 'none', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '0.35rem 0.55rem', fontSize: '0.68rem', cursor: 'pointer', fontFamily: 'monospace' };

function filterChipStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? 'var(--accent)33' : 'none',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
    color: active ? 'var(--accent)' : 'var(--muted)',
    borderRadius: '3px',
    padding: '0.2rem 0.6rem',
    fontSize: '0.68rem',
    cursor: 'pointer',
    fontFamily: 'monospace',
    letterSpacing: '0.06em',
    fontWeight: active ? 700 : 400,
  };
}

function buddyColor(recommendation: 'LEAN_YES' | 'LEAN_NO' | 'PASS') {
  if (recommendation === 'LEAN_YES') return 'var(--green)';
  if (recommendation === 'LEAN_NO') return 'var(--red)';
  return 'var(--muted)';
}
