import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { isMissingPage, reloadOnce } from '@/lib/updates';

const GONE = new TypeError('Failed to fetch dynamically imported module: https://app.example/assets/Inbox-abc.js');
const Broken = ({ error }: { error: Error | null }) => { if (error) throw error; return <p>The page</p>; };

beforeEach(() => { sessionStorage.clear(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

it('knows a missing page file in every browser’s words', () => {
  for (const words of [GONE.message, 'error loading dynamically imported module: x', 'Importing a module script failed.', 'Unable to preload CSS for /assets/a.css', "'text/html' is not a valid JavaScript MIME type."]) {
    expect(isMissingPage(new Error(words))).toBe(true);
  }
  expect(isMissingPage(new Error('x is undefined'))).toBe(false);
});

it('loads the new version by itself after an update, once', () => {
  const reload = vi.fn();
  const first = render(<ErrorBoundary reload={reload} loading={<p>Loading...</p>}><Broken error={GONE} /></ErrorBoundary>);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Loading...')).toBeInTheDocument();
  first.unmount();

  render(<ErrorBoundary reload={reload}><Broken error={GONE} /></ErrorBoundary>);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.getByText('This page couldn’t open')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(reload).toHaveBeenCalledTimes(2);
});

it('does not reload without internet, and may again after a minute', () => {
  const reload = vi.fn();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(reloadOnce(reload, 1e12)).toBe(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  expect([reloadOnce(reload, 1e12), reloadOnce(reload, 1e12 + 59_000), reloadOnce(reload, 1e12 + 61_000)]).toEqual([true, false, true]);
});

it('shows a message for other problems, and works again on another page', () => {
  const reload = vi.fn();
  const { rerender } = render(<ErrorBoundary reload={reload} resetKey="/a"><Broken error={new Error('x is undefined')} /></ErrorBoundary>);
  expect(screen.getByRole('alert')).toHaveTextContent('This page couldn’t open');
  expect(reload).not.toHaveBeenCalled();
  rerender(<ErrorBoundary reload={reload} resetKey="/b"><Broken error={null} /></ErrorBoundary>);
  expect(screen.getByText('The page')).toBeInTheDocument();
});
