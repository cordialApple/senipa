'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clearSession } from './session';

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${localStorage.getItem('token') ?? ''}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (response.status === 401 && !path.startsWith('/api/auth/')) {
    clearSession();
    window.location.assign('/login');
  }
  if (!response.ok) throw new Error(json.error ?? 'The request failed. Try again.');
  return json as T;
}

export interface Resource<T> {
  data: T | null;
  error: string | null;
  updatedAt: Date | null;
  refresh: () => Promise<void>;
}

/** Loads a resource and polls it while the tab is visible. Stale data stays on screen if a poll fails. */
export function useResource<T>(path: string | null, intervalMs = 10_000): Resource<T> {
  const [state, setState] = useState<Omit<Resource<T>, 'refresh'>>({ data: null, error: null, updatedAt: null });
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    if (!path) return;
    const request = ++latest.current;
    try {
      const data = await api<T>(path);
      if (request === latest.current) setState({ data, error: null, updatedAt: new Date() });
    } catch (err) {
      if (request === latest.current) setState((s) => ({ ...s, error: (err as Error).message }));
    }
  }, [path]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { ...state, refresh };
}
