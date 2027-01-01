'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/client/api';
import { homeFor, saveSession } from '@/lib/client/session';
import type { JwtPayload } from '@/lib/jwt';
import { Notice } from './ui';

const COPY = {
  login: { title: 'Sign In', submit: 'Sign In', prompt: 'New to Senipa?', link: 'Create Account', href: '/signup' },
  signup: { title: 'Create Account', submit: 'Create Account', prompt: 'Already registered?', link: 'Sign In', href: '/login' },
};

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const copy = COPY[mode];
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError('');
    setBusy(true);
    try {
      const { token, role } = await api<{ token: string; role: JwtPayload['role'] }>(`/api/auth/${mode}`, {
        email: form.get('email'),
        password: form.get('password'),
      });
      saveSession(token);
      router.push(homeFor(role));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <Link href="/" className="brand">Senipa</Link>
      <form onSubmit={submit} className="panel ticket">
        <h1>{copy.title}</h1>
        <label className="field">Email<input name="email" type="email" autoComplete="email" required autoFocus /></label>
        <label className="field">Password
          <input name="password" type="password" required minLength={mode === 'signup' ? 8 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
          {mode === 'signup' && <span className="muted">Minimum 8 characters</span>}
        </label>
        {error && <Notice tone="critical">{error}</Notice>}
        <button className="button primary" disabled={busy}>{busy ? 'Submitting' : copy.submit}</button>
        <p className="muted">{copy.prompt} <Link href={copy.href}>{copy.link}</Link></p>
      </form>
    </main>
  );
}
