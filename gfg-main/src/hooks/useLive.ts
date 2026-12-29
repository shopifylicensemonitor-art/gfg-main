import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from '@/lib/format';

const REFRESH_MS = 30_000;

/**
 * Loads something now, every 30 seconds while the page is on screen, and when
 * you come back to it. If a refresh fails, what was there stays and `error`
 * says why. `get` must stay the same function while it loads the same thing.
 */
export function useLive<T>(get: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++latest.current;
    // An answer that a newer question has overtaken no longer counts.
    const settle = (apply: () => void) => { if (mine === latest.current) apply(); };
    try {
      const fresh = await get();
      settle(() => { setData(fresh); setError(null); });
    } catch (e) {
      settle(() => setError(errorText(e)));
    }
  }, [get]);

  useEffect(() => {
    reload();
    const refresh = () => { if (!document.hidden) reload(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  return { data, error, reload };
}
