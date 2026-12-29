/**
 * schedule.ts — when a campaign sends, in words.
 */
import type { CampaignSchedule } from '@/api';

/** Day 1 is Monday. */
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** "08:00" the way this device writes times. */
export function clock(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** "Africa/Lagos" as "Lagos time". */
export function zoneName(zone: string): string {
  return zone === 'UTC' ? 'UTC' : `${(zone.split('/').pop() || zone).replace(/_/g, ' ')} time`;
}

function daysText(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join('');
  if (key === '1234567') return 'every day';
  if (key === '12345') return 'on weekdays';
  if (key === '67') return 'at weekends';
  return `on ${listed([...days].sort((a, b) => a - b).map((d) => DAY_NAMES[d - 1]))}`;
}

/** "Sends between 8:00 AM and 6:00 PM on weekdays (Lagos time)" */
export function scheduleText({ start_time, end_time, send_days, time_zone }: CampaignSchedule): string {
  const anyTime = start_time === end_time || (start_time === '00:00' && end_time === '23:59');
  const hours = anyTime ? 'at any time' : `between ${clock(start_time)} and ${clock(end_time)}`;
  return `Sends ${hours} ${daysText(send_days)}${time_zone ? ` (${zoneName(time_zone)})` : ''}`;
}

/** How far apart these mailboxes send, e.g. "about 1–3 minutes apart". */
export function paceText(mailboxes: { min_gap_seconds?: number; max_gap_seconds?: number }[]): string {
  if (mailboxes.length === 0) return '';
  const min = Math.min(...mailboxes.map((m) => m.min_gap_seconds ?? 60));
  const max = Math.max(...mailboxes.map((m) => m.max_gap_seconds ?? 180));
  const [unit, size] = max < 120 ? ['second', 1] : ['minute', 60];
  const from = Math.round(min / size);
  const to = Math.round(max / size);
  if (to === 0) return 'with no gap between emails';
  return `about ${from === to ? to : `${from}–${to}`} ${unit}${to === 1 ? '' : 's'} apart`;
}

/** How long something takes: "about 40 minutes", "about 3 hours", or "about 4 sending days". */
export function durationText(minutes: number, sendingDays: number): string {
  if (sendingDays > 1) return `about ${sendingDays.toLocaleString()} sending days`;
  if (minutes < 2) return 'a minute or two';
  if (minutes < 90) return `about ${minutes} minutes`;
  return `about ${Math.round(minutes / 60)} hours`;
}

/** Every time zone this browser knows, or a short list on older ones. */
export function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    const list = intl.supportedValuesOf?.('timeZone');
    if (list?.length) return list;
  } catch { /* use the short list */ }
  return ['UTC', 'Africa/Lagos', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney'];
}

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
