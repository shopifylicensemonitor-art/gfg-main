import { useEffect, useState } from 'react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { getPreferences, setPreference, usePreferences, type ThemePref } from '@/lib/preferences';
import { applyLook, isHex, keptLook } from '@/lib/look';

type Theme = 'light' | 'dark';

/** Read by the script in index.html before the page paints. */
const THEME_KEY = 'peak:theme';
/** Before the device decided, dark was written here for everyone, chosen or not. */
const OLD_KEY = 'bulk-email-theme';

function keepChoice(choice: ThemePref) {
  try {
    localStorage.setItem(THEME_KEY, choice);
    localStorage.removeItem(OLD_KEY);
  } catch { /* storage off */ }
}

function storedChoice(): ThemePref {
  const server = getPreferences().theme;
  if (server === 'dark' || server === 'light' || server === 'system') return server;
  const local = typeof window !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
  if (local === 'dark' || local === 'light') return local;
  return 'system';
}

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** The page background of each theme, for the browser's and the phone's own bars. */
const PAGE_COLOR: Record<Theme, string> = { dark: '#000000', light: '#f2f2f7' };
const EYE_CARE_COLOR: Record<Theme, string> = { dark: '#17130e', light: '#f3ead6' };

interface Look { accent: string; eyeCare: boolean }

function apply(theme: Theme, look: Look) {
  const page = (look.eyeCare ? EYE_CARE_COLOR : PAGE_COLOR)[theme];
  const root = document.documentElement;
  const isNative = Capacitor.isNativePlatform();
  root.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
  applyLook({ ...look, dark: theme === 'dark' });
  if (isNative) {
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: page }).catch(() => {});
  }
}

/**
 * The theme: Dark, Light or Match my device. The choice is saved with the
 * account (Settings → Layout) and on this device for a flash-free start.
 */
export function useTheme() {
  const prefs = usePreferences();
  const choice: ThemePref = prefs.theme === 'dark' || prefs.theme === 'light' || prefs.theme === 'system' ? prefs.theme : storedChoice();
  const [system, setSystem] = useState<Theme>(systemTheme);
  const theme: Theme = choice === 'system' ? system : choice;
  const kept = keptLook();
  const accent = isHex(prefs.accent) ? prefs.accent : kept.accent;
  const eyeCare = typeof prefs.eye_care === 'boolean' ? prefs.eye_care : kept.eyeCare;

  // Follow the device while "Match my device" is on.
  useEffect(() => {
    if (choice !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setSystem(mq.matches ? 'light' : 'dark');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [choice]);

  useEffect(() => {
    apply(theme, { accent, eyeCare });
    keepChoice(choice);
  }, [theme, choice, accent, eyeCare]);

  const setChoice = (next: ThemePref) => {
    keepChoice(next);
    if (localStorage.getItem('auth_token')) setPreference('theme', next).catch(() => {});
    else apply(next === 'system' ? systemTheme() : next, { accent, eyeCare });
  };

  const toggleTheme = () => setChoice(theme === 'dark' ? 'light' : 'dark');

  return { theme, choice, accent, eyeCare, setChoice, toggleTheme };
}
