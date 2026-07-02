'use client';

import { useEffect, useState } from 'react';
import Navbar from '@/components/Navbar';
import { PageSkeleton, ErrorState } from '@/components/Skeleton';
import { TIER_RANK, type Tier, type NextTierProgress } from '@/lib/predictorStatus';

function authHeader() {
  return { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` };
}

interface CategoryStat {
  category: string;
  closed_count: number;
  accuracy: number;
  tier: Tier;
}

interface MeCategoryStat extends CategoryStat {
  nextTierProgress: NextTierProgress | null;
}

interface UserEntry {
  userId: string;
  handle: string;
  overall: CategoryStat;
  categories: CategoryStat[];
}

interface MeEntry {
  userId: string;
  handle: string;
  overall: MeCategoryStat;
  categories: MeCategoryStat[];
}

interface PredictorsResponse {
  users: UserEntry[];
  me: MeEntry | null;
}

// Tier chip colors — dark-theme friendly.
const TIER_COLOR: Record<Tier, string> = {
  UNRANKED: 'var(--muted)',
  BRONZE: '#cd7f32',
  SILVER: '#c0c0c0',
  GOLD: '#ffd700',
  ORACLE: '#8b5cf6', // distinctive violet
};

function TierChip({ tier, label }: { tier: Tier; label?: string }) {
  const color = TIER_COLOR[tier];
  return (
    <span style={{
      display: 'inline-block',
      fontSize: '0.62rem',
      padding: '0.15rem 0.45rem',
      borderRadius: '3px',
      background: color + '22',
      color,
      border: `1px solid ${color}55`,
      letterSpacing: '0.06em',
      fontWeight: 700,
      whiteSpace: 'nowrap',
    }}>
      {label ?? tier}
    </span>
  );
}

/** Build the human incentive hint for a category's progress to the next tier. */
function hintFor(s: MeCategoryStat): string | null {
  const p = s.nextTierProgress;
  if (!p) return 'Top tier reached — Oracle.';
  const parts: string[] = [];
  if (p.tradesNeeded > 0) {
    parts.push(`${p.tradesNeeded} more prediction${p.tradesNeeded === 1 ? '' : 's'} to reach ${p.tier}`);
  }
  if (!p.accuracyMet) {
    parts.push(`Accuracy ${(s.accuracy * 100).toFixed(0)}% — need ${(p.accuracyNeeded * 100).toFixed(0)}% for ${p.tier}`);
  }
  if (parts.length === 0) return `Requirements met — ${p.tier} within reach.`;
  return parts.join(' · ');
}

export default function PredictorsPage() {
  const [data, setData] = useState<PredictorsResponse>({ users: [], me: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  function loadData() {
    setError(false);
    setLoading(true);
    fetch('/api/predictors', { headers: authHeader() })
      .then((r) => {
        if (!r.ok) throw new Error('predictors');
        return r.json();
      })
      .then((d) => setData(d && Array.isArray(d.users) ? d : { users: [], me: null }))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadData();
  }, []);

  // Community sort: tier rank desc, then closed_count desc (volume breaks ties).
  const community = [...data.users].sort((a, b) => {
    const tierDiff = TIER_RANK[b.overall.tier] - TIER_RANK[a.overall.tier];
    if (tierDiff !== 0) return tierDiff;
    return b.overall.closed_count - a.overall.closed_count;
  });

  const me = data.me;
  // Best category badges: sort a user's categories by tier rank then volume,
  // and surface those with an earned (non-UNRANKED) badge.
  function bestBadges(cats: CategoryStat[]): CategoryStat[] {
    return [...cats]
      .filter((c) => c.tier !== 'UNRANKED')
      .sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.closed_count - a.closed_count)
      .slice(0, 3);
  }

  if (loading) {
    return <PageSkeleton maxWidth="900px" rows={2} />;
  }

  if (error) {
    return (
      <>
        <Navbar />
        <main style={{ padding: '2rem', maxWidth: '900px', margin: '0 auto' }}>
          <ErrorState onRetry={loadData} message="Couldn't load predictor standings. Please try again." />
        </main>
      </>
    );
  }

  return (
    <>
      <Navbar />
      <main style={{ padding: '2rem', maxWidth: '900px', margin: '0 auto', fontFamily: 'monospace' }}>
        <h1 style={pageHeader}>Predictors</h1>

        {/* ── Your Status ─────────────────────────────────────────────── */}
        <section style={{ ...cardStyle, marginBottom: '2rem' }}>
          <h2 style={sectionHeader}>Your Status</h2>
          {!me || me.categories.length === 0 ? (
            <p style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>
              No closed predictions yet. Make some predictions to earn your first badge.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Overall</span>
                <TierChip tier={me.overall.tier} />
                <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                  {me.overall.closed_count} predictions · {(me.overall.accuracy * 100).toFixed(0)}% accuracy
                </span>
              </div>
              {me.categories
                .slice()
                .sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.closed_count - a.closed_count)
                .map((c) => (
                  <div key={c.category} style={{ borderTop: '1px solid var(--border)', paddingTop: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <TierChip tier={c.tier} label={`${c.tier}·${c.category}`} />
                      <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                        {c.closed_count} predictions · {(c.accuracy * 100).toFixed(0)}% accuracy
                      </span>
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--accent)', marginTop: '0.3rem' }}>
                      {hintFor(c)}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>

        {/* ── Community ───────────────────────────────────────────────── */}
        <section style={cardStyle}>
          <h2 style={sectionHeader}>Community</h2>
          {community.length === 0 ? (
            <p style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>No predictors ranked yet.</p>
          ) : (
            <table style={tableStyle}>
              <thead>
                <tr>
                  {['Predictor', 'Status', 'Predictions', 'Accuracy', 'Top Categories'].map((h) => (
                    <th key={h} style={thStyle}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {community.map((u) => (
                  <tr key={u.userId} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={tdStyle}>{u.handle}</td>
                    <td style={tdStyle}><TierChip tier={u.overall.tier} /></td>
                    <td style={tdStyle}>{u.overall.closed_count}</td>
                    <td style={tdStyle}>{(u.overall.accuracy * 100).toFixed(0)}%</td>
                    <td style={{ ...tdStyle, display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {bestBadges(u.categories).length === 0 ? (
                        <span style={{ color: 'var(--muted)' }}>—</span>
                      ) : (
                        bestBadges(u.categories).map((c) => (
                          <TierChip key={c.category} tier={c.tier} label={`${c.tier}·${c.category}`} />
                        ))
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}

const pageHeader: React.CSSProperties = { fontSize: '1rem', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '1.5rem', marginTop: 0 };
const cardStyle: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '6px', padding: '1.5rem' };
const sectionHeader: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: 0, marginBottom: '1rem' };
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '0.5rem 0.75rem', fontSize: '0.68rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '1px solid var(--border)' };
const tdStyle: React.CSSProperties = { padding: '0.75rem', fontFamily: 'monospace', verticalAlign: 'middle' };
