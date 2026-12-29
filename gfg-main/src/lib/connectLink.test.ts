import { beforeEach, expect, test, vi } from 'vitest';

const getAuthUrl = vi.hoisted(() => vi.fn());
vi.mock('@/api', () => ({ api: { getAuthUrl } }));

let links: typeof import('./connectLink');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  let n = 0;
  getAuthUrl.mockReset().mockImplementation(async () => ({ url: `https://google.example/?state=${++n}` }));
  links = await import('./connectLink');
});

test('uses the link it got ready, once', async () => {
  links.prepareConnectLink();
  links.prepareConnectLink();
  expect(getAuthUrl).toHaveBeenCalledTimes(1);
  expect(await links.takeConnectLink()).toBe('https://google.example/?state=1');
  expect(await links.takeConnectLink()).toBe('https://google.example/?state=2');
});

test('gets a new link when the one it has may run out', async () => {
  links.prepareConnectLink();
  vi.advanceTimersByTime(9 * 60 * 1000);
  expect(await links.takeConnectLink()).toBe('https://google.example/?state=2');
});

test('names the mailbox to reconnect', async () => {
  expect(await links.takeConnectLink('a+b@example.com')).toContain('&login_hint=a%2Bb%40example.com');
});

test('a failed preparation is tried again on the click', async () => {
  getAuthUrl.mockRejectedValueOnce(new Error('offline'));
  links.prepareConnectLink();
  await vi.advanceTimersByTimeAsync(0);
  expect(await links.takeConnectLink()).toMatch(/state=/);
});
