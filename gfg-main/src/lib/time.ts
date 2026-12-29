/** "just now", "5 min ago", "3 hr ago", then the date. */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  const minutes = Math.floor((now - t) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/** A moment close by: "now", "in 5 min", "today at 14:30", "tomorrow at 08:00", "Mon at 08:00", "3 Nov at 08:00". */
export function whenText(iso: string | null | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  const minutes = Math.round((t - now) / 60000);
  if (Math.abs(minutes) < 1) return 'now';
  if (minutes > 0 && minutes < 60) return `in ${minutes} min`;
  const days = Math.round((midnight(t) - midnight(now)) / 86400000);
  const date = new Date(t);
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday'
    : days > 1 && days < 7 ? date.toLocaleDateString(undefined, { weekday: 'short' })
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${day} at ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
