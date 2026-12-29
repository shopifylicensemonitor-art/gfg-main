import { useCallback, useRef, useState } from 'react';
import { useDailyCounter } from '@/hooks/useDailyCounter';
import { useOutreachTracker } from '@/hooks/useOutreachTracker';
import { toast } from '@/hooks/use-toast';
import { playChime } from '@/lib/chime';
import { milestoneBetween, momentFor, type Goals } from '@/lib/goals';
import type { Person } from '@/lib/quickPeople';

const MARKS = 'bulk-email-sent-status';
const EVER = 'bulk-email-cumulative-sent';

function readMarks(): Set<string> {
  const stored = localStorage.getItem(MARKS) || '';
  if (!stored.startsWith('{')) return new Set(stored.split(',').filter(Boolean));
  try {
    return new Set(Object.entries(JSON.parse(stored)).filter(([, on]) => on).map(([key]) => key));
  } catch {
    return new Set();
  }
}
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage is full; it still counts until you leave */ } };

/** Which people of this list you already opened in your mail app, and how many today. Kept in this browser. */
export function useOpened(list: string, goals: Goals) {
  const [marks, setMarks] = useState(readMarks);
  // "It didn't open" comes seconds later, from a message on the screen: it must see the marks as they are then.
  const newest = useRef(marks);
  const { count: today, increment } = useDailyCounter();
  const { addLogs } = useOutreachTracker();
  const lastSound = useRef(0);
  // Marks are stored with commas between them.
  const keyOf = useCallback((email: string) => `${(list || 'default').replace(/,/g, ' ')}:${email.toLowerCase()}`, [list]);
  const isOpened = useCallback((email: string) => marks.has(keyOf(email)), [marks, keyOf]);

  const store = (next: Set<string>, change: number) => {
    const ever = Math.max(0, parseInt(localStorage.getItem(EVER) || '0', 10) || 0);
    newest.current = next;
    setMarks(next);
    keep(MARKS, [...next].join(','));
    keep(EVER, String(Math.max(0, ever + change)));
    increment(change);
    return ever;
  };

  /** Now, before the mail app takes over the screen. */
  const mark = (people: Person[]) => {
    const fresh = people.filter((p) => !newest.current.has(keyOf(p.email)));
    if (fresh.length === 0) return;
    const ever = store(new Set([...newest.current, ...fresh.map((p) => keyOf(p.email))]), fresh.length);
    addLogs(fresh.map(({ email, fields }) => ({ email, name: fields.first_name, storeName: fields.store_name, niche: fields.niche, type: people.length > 1 ? 'bcc' : 'individual' })));
    const moment = momentFor(today, today + fresh.length, goals);
    const round = milestoneBetween(ever, ever + fresh.length);
    if (moment) {
      if (moment.sound === 'goal' || Date.now() - lastSound.current >= goals.quiet * 1000) {
        playChime(moment.sound, goals.tone);
        lastSound.current = Date.now();
      }
      toast({ title: moment.title, description: moment.description });
    } else if (round) {
      toast({ title: `${round.toLocaleString()} emails opened so far` });
    }
  };
  const unmark = (people: Person[]) => {
    const known = people.filter((p) => newest.current.has(keyOf(p.email)));
    const gone = new Set(known.map((p) => keyOf(p.email)));
    if (gone.size > 0) store(new Set([...newest.current].filter((key) => !gone.has(key))), -gone.size);
  };
  return { isOpened, mark, unmark, today };
}
