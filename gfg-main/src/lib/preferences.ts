import { useEffect, useState } from 'react';
import { api } from '@/api';
import { ADMIN_ITEM, ALL_APP_ITEMS, MOBILE_TABS } from '@/lib/navigation';

/**
 * Layout preferences (Settings → Layout). Saved on the server so the browser
 * and the phone app match, and cached on this device so the app opens with
 * them straight away.
 */

export type ThemePref = 'dark' | 'light' | 'system';
export type Density = 'comfortable' | 'compact';

export interface DashboardSection {
  id: string;
  visible: boolean;
}

export interface Preferences {
  dashboard_sections?: DashboardSection[];
  hidden_nav?: string[];
  mobile_tabs?: string[];
  density?: Density;
  theme?: ThemePref;
  /** The main colour, as #rrggbb. */
  accent?: string;
  /** Warmer, softer colours. */
  eye_care?: boolean;
  /** Your own fonts for emails. */
  email_fonts?: { name: string; kind: string }[];
  start_page?: string;
  chart_type?: 'bar' | 'line';
  setup_hidden?: boolean;
  [key: string]: unknown;
}

/** Dashboard sections in their default order. Opens & clicks are off by default. */
export const DASHBOARD_SECTIONS: { id: string; label: string; hint: string; defaultOn: boolean }[] = [
  { id: 'today', label: 'Today', hint: 'Sent, replies, waiting, failed', defaultOn: true },
  { id: 'attention', label: 'Needs attention', hint: 'Only shows when something is wrong', defaultOn: true },
  { id: 'campaigns', label: 'Active campaigns', hint: 'Progress and pause / resume', defaultOn: true },
  { id: 'senders', label: 'Senders', hint: "Each mailbox's sends today", defaultOn: true },
  { id: 'chart', label: 'Last 7 days chart', hint: 'Sent and failed per day', defaultOn: true },
  { id: 'latest', label: 'Latest sends', hint: 'The last 5 emails', defaultOn: true },
  { id: 'opens', label: 'Opens & clicks', hint: 'Estimates only', defaultOn: false },
];

export const DEFAULT_DASHBOARD: DashboardSection[] = DASHBOARD_SECTIONS.map((s) => ({ id: s.id, visible: s.defaultOn }));

/** Pages that can be hidden from the menu. Home, Settings and Account always stay. */
export const ALWAYS_SHOWN = ['/dashboard', '/settings', '/account'];

/** Fills in sections added after the user saved, and drops unknown ones. */
export function dashboardLayout(saved?: DashboardSection[]): DashboardSection[] {
  const known = new Set(DASHBOARD_SECTIONS.map((s) => s.id));
  const list = (Array.isArray(saved) ? saved : []).filter((s) => s && known.has(s.id));
  const seen = new Set(list.map((s) => s.id));
  return [...list.map((s) => ({ id: s.id, visible: !!s.visible })), ...DEFAULT_DASHBOARD.filter((s) => !seen.has(s.id))];
}

/** The 4 bottom tabs on phones: saved choice if valid, else the default. */
export function mobileTabs(prefs: Preferences): string[] {
  const valid = new Set(ALL_APP_ITEMS.map((i) => i.path));
  const hidden = new Set(prefs.hidden_nav || []);
  const picked = (prefs.mobile_tabs || []).filter((p) => valid.has(p) && !hidden.has(p));
  const unique = [...new Set(picked)];
  return unique.length === 4 ? unique : MOBILE_TABS.filter((p) => !hidden.has(p) || p === '/dashboard');
}

/** Where to go after signing in. */
export function startPage(prefs: Preferences): string {
  const p = prefs.start_page;
  const valid = new Set([...ALL_APP_ITEMS.map((i) => i.path), ADMIN_ITEM.path]);
  return typeof p === 'string' && valid.has(p) ? p : '/dashboard';
}

const CACHE_KEY = 'peak:prefs';

function readCache(): Preferences {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { return {}; }
}

let state: Preferences = readCache();
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<(p: Preferences) => void>();
/** Changes made while the server copy was loading; they win over that (older) copy. */
let changedDuringLoad: Partial<Preferences> | null = null;

function publish(next: Preferences) {
  state = next;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* storage full or private mode */ }
  listeners.forEach((l) => l(next));
}

/** Loads from the server once per page load (when signed in). */
export function loadPreferences(force = false): Promise<void> {
  if (!localStorage.getItem('auth_token')) return Promise.resolve();
  if (loaded && !force) return Promise.resolve();
  if (loading && !force) return loading;
  changedDuringLoad = {};
  loading = api.getPreferences()
    .then((p) => {
      loaded = true;
      const next = { ...((p || {}) as Preferences), ...changedDuringLoad };
      for (const [k, v] of Object.entries(changedDuringLoad || {})) if (v === undefined) delete next[k];
      publish(next);
    })
    .catch(() => { /* keep the cached copy */ })
    .finally(() => { loading = null; changedDuringLoad = null; });
  return loading;
}

export function getPreferences(): Preferences {
  return state;
}

/** Saves one preference. Updates the screen at once; puts it back if the save fails. */
export async function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): Promise<void> {
  const before = state;
  if (changedDuringLoad) changedDuringLoad[key] = value;
  publish({ ...state, [key]: value });
  try {
    await api.setPreference(String(key), value);
  } catch (err) {
    publish(before);
    throw err;
  }
}

/** Back to the default for one preference. */
export async function resetPreference(key: keyof Preferences): Promise<void> {
  const before = state;
  if (changedDuringLoad) changedDuringLoad[key] = undefined;
  const next = { ...state };
  delete next[key];
  publish(next);
  try {
    await api.resetPreference(String(key));
  } catch (err) {
    publish(before);
    throw err;
  }
}

/** Forget this device's copy (on sign-out). */
export function clearPreferencesCache() {
  loaded = false;
  state = {};
  try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}

export function usePreferences(): Preferences {
  const [prefs, setPrefs] = useState<Preferences>(state);
  useEffect(() => {
    listeners.add(setPrefs);
    setPrefs(state);
    loadPreferences();
    return () => { listeners.delete(setPrefs); };
  }, []);
  return prefs;
}
