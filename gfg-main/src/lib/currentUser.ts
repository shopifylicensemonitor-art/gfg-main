import { useEffect, useState } from 'react';
import { api } from '@/api';

export interface CurrentUser {
  id: number;
  email: string;
  name: string;
  role: string;
  picture?: string;
  is_admin?: boolean;
}

let cached: Promise<CurrentUser | null> | null = null;

/** The signed-in user, fetched once per page load and shared. */
export function loadCurrentUser(force = false): Promise<CurrentUser | null> {
  if (!cached || force) {
    cached = api.getCurrentUser().catch(() => null);
  }
  return cached;
}

export function useCurrentUser(): CurrentUser | null {
  const [user, setUser] = useState<CurrentUser | null>(null);
  useEffect(() => {
    let alive = true;
    loadCurrentUser().then((u) => { if (alive) setUser(u); });
    return () => { alive = false; };
  }, []);
  return user;
}
