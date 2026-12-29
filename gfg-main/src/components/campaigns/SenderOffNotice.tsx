import { useEffect, useState } from 'react';
import { api } from '@/api';

/** Shown when this server's background sender is off: a campaign then only moves while someone uses the app. */
export function SenderOffNotice() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    api.getSettings().then((s) => setOff(s.SCHEDULER_ENABLED !== 'true')).catch(() => { /* say nothing we don't know */ });
  }, []);
  if (!off) return null;
  return (
    <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground">
      The background sender is off on this server, so campaigns only send while someone is using the app.
    </p>
  );
}
