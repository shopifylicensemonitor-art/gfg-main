import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTheme } from '@/hooks/useTheme';

const device = (light: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: light && query.includes('light'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it('follows the device until you choose', () => {
  localStorage.setItem('bulk-email-theme', 'dark'); // written for everyone before, chosen or not
  device(true);
  expect(renderHook(() => useTheme()).result.current.theme).toBe('light');
  device(false);
  expect(renderHook(() => useTheme()).result.current.theme).toBe('dark');
  localStorage.setItem('peak:theme', 'light');
  expect(renderHook(() => useTheme()).result.current.theme).toBe('light');
});
