'use client';

import { type ReactNode, useEffect, useId, useRef } from 'react';
import { percentOf } from '@/lib/client/format';
import type { Resource } from '@/lib/client/api';
import { Icon } from './Icon';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export function Panel({ title, note, children, flush }: { title: string; note?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {note && <span className="note">{note}</span>}
      </div>
      <div className={flush ? undefined : 'panel-body'}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, tone = '', detail }: { label: string; value: string; tone?: string; detail?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone}`}>{value}</div>
      {detail && <div className="stat-detail">{detail}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'good' | 'warning' | 'critical' | 'info';

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Utilization of a limit, or progress to a goal. The percentage is always printed, so color is never the only signal. */
export function Meter({ label, value, limit, caption, kind = 'limit' }: { label: string; value: string; limit: string; caption?: ReactNode; kind?: 'limit' | 'progress' }) {
  const pct = percentOf(value, limit);
  const level = kind === 'progress' ? 'progress' : pct >= 100 ? 'critical' : pct >= 75 ? 'warning' : 'normal';
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="num">{pct.toFixed(pct > 0 && pct < 10 ? 1 : 0)}%</span>
      </div>
      <div className="meter-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(pct))}>
        <div className={`meter-fill ${level}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      {caption && <div className="meter-caption num">{caption}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'good' | 'critical' | 'warning'; children: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === 'good' ? 'status' : 'alert'}>
      <Icon name={tone === 'good' ? 'check' : 'alert'} />
      <span>{children}</span>
    </div>
  );
}

/** Placeholder, error or content for a polled resource. */
export function Loaded<T>({ resource, children }: { resource: Resource<T>; children: (data: T) => ReactNode }) {
  if (resource.data !== null) {
    return (
      <>
        {resource.error && <Notice tone="warning">Refresh failed. Last data shown.</Notice>}
        {children(resource.data)}
      </>
    );
  }
  if (resource.error) {
    return (
      <Empty title="Data Unavailable">
        {resource.error} <button className="link" onClick={() => void resource.refresh()}>Retry</button>
      </Empty>
    );
  }
  return (
    <div className="skeletons" aria-busy="true" aria-label="Loading">
      {[72, 72, 220].map((height, i) => <div key={i} className="skeleton" style={{ height }} />)}
    </div>
  );
}

export function Refresh({ resource }: { resource: Resource<unknown> }) {
  return (
    <button className="button" onClick={() => void resource.refresh()} title="Refresh now">
      <Icon name="refresh" />
      <span className="num">{resource.updatedAt ? resource.updatedAt.toLocaleTimeString('en-US', { hour12: false }) : 'Loading'}</span>
    </button>
  );
}

/** Side panel or centered dialog. The native dialog element supplies the focus trap and Escape handling. */
export function Dialog({ title, onClose, children, variant = 'modal' }: { title: string; onClose: () => void; children: ReactNode; variant?: 'modal' | 'drawer' }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={variant}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="dialog-inner">
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (value: T) => void; tabs: Array<{ id: T; label: string; count?: number }> }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button key={tab.id} role="tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}>
          {tab.label}
          {tab.count !== undefined && <span className="count num">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
