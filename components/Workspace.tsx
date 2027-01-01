'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { type Resource, useResource } from '@/lib/client/api';
import { clearSession, readSession } from '@/lib/client/session';
import type { AccountRisk } from '@/lib/client/types';
import type { JwtPayload } from '@/lib/jwt';
import { Icon, type IconName } from './Icon';
import { Notice } from './ui';

interface WorkspaceValue {
  /** Null for administrators, who have no trading account. */
  risk: Resource<AccountRisk>;
  isAdmin: boolean;
  notify: (message: string, tone?: 'good' | 'critical') => void;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside Workspace');
  return value;
}

const NAV: Array<{ href: string; label: string; icon: IconName; role?: JwtPayload['role'] }> = [
  { href: '/dashboard', label: 'Portfolio', icon: 'portfolio', role: 'TRADER' },
  { href: '/markets', label: 'Markets', icon: 'markets' },
  { href: '/blotter', label: 'Blotter', icon: 'blotter', role: 'TRADER' },
  { href: '/risk', label: 'Risk', icon: 'risk', role: 'TRADER' },
  { href: '/admin', label: 'Operations', icon: 'operations', role: 'ADMIN' },
];

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem('theme', next);
  } catch {
    // The choice just does not persist.
  }
}

export function Workspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<JwtPayload | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; tone: 'good' | 'critical' } | null>(null);

  useEffect(() => {
    const current = readSession();
    if (current) setSession(current);
    else router.replace('/login');
  }, [router]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const notify = useCallback<WorkspaceValue['notify']>((message, tone = 'good') => setToast({ id: Date.now(), message, tone }), []);
  const risk = useResource<AccountRisk>(session?.role === 'TRADER' ? '/api/risk' : null);

  // Announce settlements that arrive while the workspace is open. The first load sets the baseline.
  const events = risk.data?.events;
  const announced = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!events) return;
    const settled = events.filter((e) => e.event_type === 'MARKET_SETTLED');
    const fresh = announced.current && settled.find((e) => !announced.current!.has(e.id));
    announced.current = new Set(settled.map((e) => e.id));
    if (fresh) notify(`${fresh.market_title}: ${fresh.detail}`);
  }, [events, notify]);

  if (!session) return null;

  return (
    <WorkspaceContext.Provider value={{ risk, notify, isAdmin: session.role === 'ADMIN' }}>
      <a className="skip" href="#content">Skip to content</a>
      <div className="shell">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">Senipa</div>
          {NAV.filter((item) => !item.role || item.role === session.role).map((item) => (
            <Link key={item.href} href={item.href} aria-current={pathname === item.href ? 'page' : undefined}>
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="main">
          <div className="topbar">
            <span className="environment">Simulation</span>
            <span className="spacer" />
            <span className="user">{session.email}</span>
            <button className="icon-button" onClick={toggleTheme} aria-label="Switch theme" title="Switch theme"><Icon name="theme" /></button>
            <button className="icon-button" onClick={() => { clearSession(); router.push('/login'); }} aria-label="Sign out" title="Sign out"><Icon name="signout" /></button>
          </div>
          <main id="content">
            {risk.data?.status === 'HALTED' && (
              <Notice tone="critical">
                Trading Halted: Drawdown limit reached. Closing trades only.
              </Notice>
            )}
            {children}
          </main>
        </div>
      </div>
      {toast && <div className="toast" key={toast.id}><Notice tone={toast.tone}>{toast.message}</Notice></div>}
    </WorkspaceContext.Provider>
  );
}
