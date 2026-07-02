'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function Home() {
  const router = useRouter();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    // Already signed in → straight to the dashboard.
    if (localStorage.getItem('token')) {
      router.replace('/dashboard');
      return;
    }
    setChecked(true);
  }, [router]);

  // Avoid a flash of the landing page while we check for a token.
  if (!checked) return null;

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '2rem',
        fontFamily: 'monospace',
        background: 'var(--bg)',
      }}
    >
      <span style={{ fontWeight: 700, letterSpacing: '0.3em', color: 'var(--accent)', fontSize: '0.85rem' }}>
        SENIPA
      </span>
      <h1 style={{ fontSize: '1.6rem', fontWeight: 700, margin: '1rem 0 0.75rem', letterSpacing: '-0.01em', maxWidth: '640px' }}>
        A prop-trading challenge on prediction markets.
      </h1>
      <p style={{ fontSize: '0.9rem', color: 'var(--muted)', maxWidth: '520px', lineHeight: 1.6, margin: 0 }}>
        Trade a $10,000 simulated account. Hit the profit target without blowing the
        drawdown limit and get <span style={{ color: 'var(--green)' }}>FUNDED</span>.
      </p>

      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '2rem' }}>
        <a href="/login" style={{ ...btnStyle, background: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)' }}>
          Log in
        </a>
        <a href="/signup" style={{ ...btnStyle, background: 'none', color: 'var(--text)', border: '1px solid var(--border)' }}>
          Sign up
        </a>
      </div>
    </main>
  );
}

const btnStyle: React.CSSProperties = {
  padding: '0.6rem 1.4rem',
  borderRadius: '4px',
  fontSize: '0.8rem',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  textDecoration: 'none',
  fontWeight: 600,
};
