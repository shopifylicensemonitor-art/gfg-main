import { useEffect, useState } from 'react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { getPreferences, setPreference, usePreferences, type ThemePref } from '@/lib/preferences';

type Theme = 'light' | 'dark';

/** Read by the script in index.html before the page paints. */
const THEME_KEY = 'bulk-email-theme';

function storedChoice(): ThemePref {
  const server = getPreferences().theme;
  if (server === 'dark' || server === 'light' || server === 'system') return server;
  const local = typeof window !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
  if (local === 'dark' || local === 'light' || local === 'system') return local;
  return 'dark'; // Dark is the default look; light stays one tap away.
}

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** The page background of each theme, for the browser's and the phone's own bars. */
const PAGE_COLOR: Record<Theme, string> = { dark: '#04060b', light: '#f3f4f6' };

function apply(theme: Theme) {
  const root = document.documentElement;
  const isNative = Capacitor.isNativePlatform();
  root.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE_COLOR[theme]);
  if (isNative) {
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: PAGE_COLOR[theme] }).catch(() => {});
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

  // Follow the device while "Match my device" is on.
  useEffect(() => {
    if (choice !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setSystem(mq.matches ? 'light' : 'dark');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [choice]);

  useEffect(() => {
    apply(theme);
    try { localStorage.setItem(THEME_KEY, choice); } catch { /* ignore */ }
  }, [theme, choice]);

  const setChoice = (next: ThemePref) => {
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    if (localStorage.getItem('auth_token')) setPreference('theme', next).catch(() => {});
    else apply(next === 'system' ? systemTheme() : next);
  };

  const toggleTheme = () => setChoice(theme === 'dark' ? 'light' : 'dark');

  return { theme, choice, setChoice, toggleTheme };
}
