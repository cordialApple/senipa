'use client';

import Navbar from '@/components/Navbar';

/** A single pulsing placeholder bar. Composed to build loading states. */
export default function Skeleton({
  width = '100%',
  height = '1rem',
  style,
}: {
  width?: string | number;
  height?: string | number;
  style?: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden
      style={{
        width,
        height,
        background: 'var(--border)',
        borderRadius: '4px',
        animation: 'skeleton-pulse 1.4s ease-in-out infinite',
        ...style,
      }}
    />
  );
}

/**
 * Full-page loading placeholder rendered under the shared Navbar: a title bar
 * plus a handful of card-height blocks. Keeps every data page's Loading state
 * visually consistent.
 */
export function PageSkeleton({ maxWidth = '1200px', rows = 3 }: { maxWidth?: string; rows?: number }) {
  return (
    <>
      <Navbar />
      <main style={{ padding: '2rem', maxWidth, margin: '0 auto' }}>
        <Skeleton width="180px" height="1.2rem" style={{ marginBottom: '2rem' }} />
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} height="72px" style={{ marginBottom: '1rem' }} />
        ))}
      </main>
    </>
  );
}

/**
 * Consistent inline error box with a Retry button. `onRetry` re-runs the
 * page's load function.
 */
export function ErrorState({
  onRetry,
  message = 'Something went wrong while loading this page.',
}: {
  onRetry: () => void;
  message?: string;
}) {
  return (
    <div
      role="alert"
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--red)',
        borderRadius: '6px',
        padding: '1.25rem 1.5rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ fontSize: '0.8rem', color: 'var(--text)' }}>{message}</span>
      <button
        onClick={onRetry}
        style={{
          background: 'none',
          border: '1px solid var(--red)',
          color: 'var(--red)',
          padding: '0.35rem 0.9rem',
          borderRadius: '4px',
          cursor: 'pointer',
          fontSize: '0.75rem',
          fontFamily: 'monospace',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
        }}
      >
        Retry
      </button>
    </div>
  );
}
