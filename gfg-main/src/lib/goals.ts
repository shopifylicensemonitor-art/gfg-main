/**
 * goals.ts — your daily goal and the sounds along the way, for emails you open
 * in your own mail app. Set under Settings → Sending; kept in your account.
 */
export type Tone = 'classic' | 'digital' | 'melody';

export interface Goals {
  /** Emails a day; opening stops there. null is no goal. */
  goal: number | null;
  /** A chime every so many emails. 0 is never. */
  every: number;
  /** Also this many emails before it, and after it. 0 is not. */
  before: number;
  after: number;
  /** The chime on the number itself. */
  exact: boolean;
  /** At least this many seconds between two sounds. */
  quiet: number;
  tone: Tone;
}

export const NO_GOALS: Goals = { goal: null, every: 200, before: 5, after: 5, exact: true, quiet: 10, tone: 'classic' };

const whole = (value: unknown, usual: number, least: number, most: number) => {
  const n = parseInt(String(value ?? ''), 10);
  return Number.isNaN(n) ? usual : Math.min(most, Math.max(least, n));
};

/** What was saved, with anything missing or damaged filled in. */
export function cleanGoals(saved: unknown): Goals {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof Goals, unknown>>;
  return {
    goal: whole(s.goal, 0, 0, 100_000) || null,
    every: whole(s.every, NO_GOALS.every, 0, 100_000),
    before: whole(s.before, NO_GOALS.before, 0, 50),
    after: whole(s.after, NO_GOALS.after, 0, 50),
    exact: s.exact !== false,
    quiet: whole(s.quiet, NO_GOALS.quiet, 0, 60),
    tone: s.tone === 'digital' || s.tone === 'melody' ? s.tone : 'classic',
  };
}

/** What this browser kept before goals were saved in the account. */
export function goalsOnThisDevice(): Goals {
  const read = (key: string) => localStorage.getItem(`peakx-${key}`) ?? undefined;
  return cleanGoals({
    goal: read('send-goal'), every: read('alarm-interval-step'), before: read('alarm-warning-buffer'), after: read('alarm-followup-buffer'),
    exact: read('alarm-enable-exact') !== 'false', quiet: read('alarm-cooldown-sec'), tone: read('alarm-tone'),
  });
}

export type Sound = 'goal' | 'alarm' | 'warning' | 'followup';
export interface Moment { sound: Sound; title: string; description?: string }

const n = (value: number) => value.toLocaleString();

/** What going from one count of today to the next deserves; the most important one, or null. */
export function momentFor(from: number, to: number, goals: Goals): Moment | null {
  if (to <= from) return null;
  const { goal, every, before, after, exact } = goals;
  if (goal && from < goal && to >= goal) return { sound: 'goal', title: `Goal reached: ${n(goal)} today`, description: 'No more open today. You can raise it under Settings.' };
  if (!every) return null;
  /** The last whole step at or under a number. */
  const step = (value: number) => Math.floor(value / every) * every;
  if (exact && step(to) > step(from)) return { sound: 'alarm', title: `${n(step(to))} emails today` };
  const next = step(to) + every;
  if (before > 0 && before < every && to >= next - before && from < next - before) return { sound: 'warning', title: `${n(next - to)} more to ${n(next)}` };
  const past = step(to) + after;
  if (after > 0 && after < every && step(to) > 0 && to >= past && from < past) return { sound: 'followup', title: `${n(to)} emails today`, description: `${n(to - step(to))} past ${n(step(to))}.` };
  return null;
}

const MILESTONES = [10, 25, 50, ...[100, 1000, 10_000, 100_000, 1_000_000].flatMap((k) => [k, 2.5 * k, 5 * k, 7.5 * k]), 10_000_000];
/** The biggest round number passed, counting everything you ever opened. */
export const milestoneBetween = (from: number, to: number) => MILESTONES.filter((m) => from < m && to >= m).pop() ?? null;
