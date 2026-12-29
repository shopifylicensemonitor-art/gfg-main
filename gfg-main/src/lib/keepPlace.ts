/**
 * keepPlace.ts — after a reload (yours, or a phone browser that dropped the
 * page while you were in another app) every page is where you left it: the same
 * spot, filters and open sections. Kept in this tab only, for the page you're
 * on; opening a page anew starts it fresh.
 */
import { useEffect, useState } from 'react';

const KEY = 'peak:place';
/** How long a page may take to grow back to where you were. */
const PATIENCE = 20_000;

interface Place { path: string; y: number; panes: Record<string, number>; kept: Record<string, unknown> }

const pathNow = () => (window.location.hash.startsWith('#/') ? window.location.hash.slice(1).split('?')[0] : window.location.pathname);
const fresh = (path: string): Place => ({ path, y: 0, panes: {}, kept: {} });

function load(): Place {
  try {
    // The browser gives a page its history state back on a reload; a page opened anew has none.
    const saved = window.history.state ? JSON.parse(sessionStorage.getItem(KEY) || 'null') as Place | null : null;
    if (saved?.path === pathNow()) return { ...fresh(saved.path), ...saved };
  } catch { /* unreadable: start fresh */ }
  return fresh(pathNow());
}

let place = load();
/** Set until the page is back where it was. */
let returning = place.y > 0 || Object.values(place.panes).some((y) => y > 0);

function here(): Place {
  if (place.path !== pathNow()) {
    place = fresh(pathNow());
    returning = false;
  }
  return place;
}

function store() {
  try { sessionStorage.setItem(KEY, JSON.stringify(here())); } catch { /* full or private: only a convenience */ }
}

/** useState that survives a reload. The name is unique on its page; the value must fit in JSON. Never for passwords. */
export function useKept<T>(name: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    const { kept } = here();
    return name in kept ? kept[name] as T : initial instanceof Function ? initial() : initial;
  });
  const path = pathNow();
  useEffect(() => { here().kept[name] = value; store(); }, [name, value, path]);
  return [value, setValue] as const;
}

const panes = () => [...document.querySelectorAll<HTMLElement>('[data-keep-scroll]')];

/** Follows where the page is, and brings it back after a reload. Started once, before the first render. */
export function startKeepingPlace() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    const now = here();
    if (returning) return; // not there yet: another reload must still find the old spot
    now.y = Math.round(window.scrollY);
    now.panes = Object.fromEntries(panes().map((pane) => [pane.dataset.keepScroll!, Math.round(pane.scrollTop)]));
    store();
  };
  document.addEventListener('scroll', () => { timer ??= setTimeout(save, 150); }, { capture: true, passive: true });
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });

  if (!returning) return;
  const before = window.history.scrollRestoration;
  window.history.scrollRestoration = 'manual';
  const { path, y } = place;
  const wanted = { ...place.panes };
  const started = Date.now();
  let steadySince = 0;
  const yours = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const stop = () => {
    clearInterval(tries);
    returning = false;
    window.history.scrollRestoration = before;
    yours.forEach((type) => window.removeEventListener(type, stop, true));
  };
  const go = () => {
    if (pathNow() !== path || Date.now() - started > PATIENCE) { stop(); return; }
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: 'instant' });
    const open = panes();
    for (const pane of open) {
      const top = wanted[pane.dataset.keepScroll!] ?? 0;
      if (Math.abs(pane.scrollTop - top) > 1) pane.scrollTop = top;
    }
    const there = Math.abs(window.scrollY - y) <= 1
      && Object.entries(wanted).every(([name, top]) => top === 0 || open.some((pane) => pane.dataset.keepScroll === name && Math.abs(pane.scrollTop - top) <= 1));
    if (!there) steadySince = 0;
    else if (!steadySince) steadySince = Date.now();
    else if (Date.now() - steadySince > 1500) stop(); // the rest has loaded above it too
  };
  const tries = setInterval(go, 60);
  // Once you touch the page, it's yours.
  yours.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }));
}
