'use client';

import { useMemo, useSyncExternalStore } from 'react';

export interface CurrentUser {
  id: string;
  email: string;
  firstName?: string | null;
  tenantId: string;
  roleSlug: string;
  permissions: string[];
}

/** The raw string: React compares snapshots by identity, and a freshly parsed object is always a new one. */
const getSnapshot = () => localStorage.getItem('user');

function subscribe(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
}

export function useCurrentUser(): CurrentUser | null {
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => null);
  return useMemo(() => {
    try {
      return raw ? (JSON.parse(raw) as CurrentUser) : null;
    } catch {
      return null;
    }
  }, [raw]);
}

/** Same rule as the API's guard. It only decides what to show; the API still checks every request. */
export function useCan(permission: string): boolean {
  const user = useCurrentUser();
  return !!user && (user.roleSlug === 'super_admin' || user.permissions.includes(permission));
}
