import type { JwtPayload } from '@/lib/jwt';

const WEEK_SECONDS = 60 * 60 * 24 * 7;

export function saveSession(token: string): void {
  localStorage.setItem('token', token);
  document.cookie = `token=${token}; path=/; max-age=${WEEK_SECONDS}; SameSite=Strict`;
}

export function clearSession(): void {
  localStorage.removeItem('token');
  document.cookie = 'token=; path=/; max-age=0; SameSite=Strict';
}

/** Reads the session for display. The server verifies the token on every request. */
export function readSession(): JwtPayload | null {
  try {
    const payload = localStorage.getItem('token')?.split('.')[1];
    return payload ? JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) : null;
  } catch {
    return null;
  }
}

export const homeFor = (role: JwtPayload['role']): string => (role === 'ADMIN' ? '/admin' : '/dashboard');
