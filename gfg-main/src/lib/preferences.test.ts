import { describe, expect, it, vi, beforeEach } from 'vitest';

let resolveLoad: (v: Record<string, unknown>) => void = () => {};
vi.mock('@/api', () => ({
  api: {
    getPreferences: vi.fn(() => new Promise((r) => { resolveLoad = r; })),
    setPreference: vi.fn(() => Promise.resolve({ success: true })),
    resetPreference: vi.fn(() => Promise.resolve({ success: true })),
  },
}));

describe('preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('auth_token', 't');
    vi.resetModules();
  });

  it('keeps a change made while the server copy is still loading', async () => {
    const prefs = await import('./preferences');
    const load = prefs.loadPreferences();
    await prefs.setPreference('theme', 'light');
    resolveLoad({ theme: 'dark', density: 'compact' }); // older copy from before the change
    await load;
    expect(prefs.getPreferences()).toMatchObject({ theme: 'light', density: 'compact' });
  });

  it('phone tabs fall back to the default unless exactly 4 valid pages are saved', async () => {
    const { mobileTabs } = await import('./preferences');
    expect(mobileTabs({ mobile_tabs: ['/inbox'] })).toEqual(['/dashboard', '/campaigns', '/inbox', '/contacts']);
    expect(mobileTabs({ mobile_tabs: ['/dashboard', '/send', '/inbox', '/templates'] })).toEqual(['/dashboard', '/send', '/inbox', '/templates']);
    expect(mobileTabs({ mobile_tabs: ['/dashboard', '/nope', '/inbox', '/templates'] })).toHaveLength(4);
  });

  it('dashboard layout adds new sections and drops unknown ones', async () => {
    const { dashboardLayout } = await import('./preferences');
    const out = dashboardLayout([{ id: 'latest', visible: false }, { id: 'gone', visible: true }]);
    expect(out[0]).toEqual({ id: 'latest', visible: false });
    expect(out.some((s) => s.id === 'gone')).toBe(false);
    expect(out.find((s) => s.id === 'opens')?.visible).toBe(false);
    expect(out).toHaveLength(7);
  });
});
