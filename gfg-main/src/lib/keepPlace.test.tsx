import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The page loads again: the module starts over, the browser's own memory stays. */
const reload = async () => { vi.resetModules(); return import('./keepPlace'); };

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({ idx: 0 }, '', '/logs');
});

describe('useKept', () => {
  it('is the same after a reload', async () => {
    const { useKept } = await reload();
    const a = renderHook(() => useKept('filter', 'all'));
    act(() => a.result.current[1]('failed'));
    const again = await reload();
    expect(renderHook(() => again.useKept('filter', 'all')).result.current[0]).toBe('failed');
  });

  it('starts fresh on another page, and when the page is opened anew', async () => {
    const { useKept } = await reload();
    const first = renderHook(() => useKept('filter', 'all'));
    act(() => first.result.current[1]('failed'));
    window.history.replaceState(null, '', '/logs');
    const anew = await reload();
    expect(renderHook(() => anew.useKept('filter', 'all')).result.current[0]).toBe('all');
    const second = renderHook(() => anew.useKept('filter', 'all'));
    act(() => second.result.current[1]('failed'));
    window.history.pushState({ idx: 1 }, '', '/tracker');
    expect(renderHook(() => anew.useKept('filter', 'all')).result.current[0]).toBe('all');
  });
});

it('goes back to the spot once the page is long enough', async () => {
  vi.useFakeTimers();
  try {
    sessionStorage.setItem('peak:place', JSON.stringify({ path: '/logs', y: 900, panes: {}, kept: {} }));
    let longest = 100;
    let y = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) => { y = Math.min(longest, to.top!); }) as never);
    (await reload()).startKeepingPlace();
    vi.advanceTimersByTime(500);
    expect(y).toBe(100);
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(sessionStorage.getItem('peak:place')!).y).toBe(900);
    longest = 5000;
    vi.advanceTimersByTime(200);
    expect(y).toBe(900);
    window.dispatchEvent(new Event('wheel'));
    y = 40;
    vi.advanceTimersByTime(500);
    expect(y).toBe(40);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
