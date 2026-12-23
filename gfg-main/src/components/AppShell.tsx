import { useState, useEffect, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { loadPreferences, startPage, usePreferences, getPreferences } from '@/lib/preferences';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { MobileBottomNav } from './MobileBottomNav';
import { QuickCreate } from './QuickCreate';
import { CommandSearch } from './CommandSearch';

interface AppShellProps {
  children: ReactNode;
}

const COLLAPSE_KEY = 'peak:sidebar-collapsed';

/**
 * The frame around every signed-in page.
 * Phones and tablets: slim top bar, bottom tabs and a + button.
 * Desktop: the grouped sidebar (icon-only when collapsed, remembered), content
 * capped at 1,200px wide.
 */
export function AppShell({ children }: AppShellProps) {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const prefs = usePreferences();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Density (Settings → Layout).
  useEffect(() => {
    document.documentElement.dataset.density = prefs.density === 'compact' ? 'compact' : 'comfortable';
  }, [prefs.density]);

  // Right after signing in, open the chosen start page (once the account's layout has loaded).
  useEffect(() => {
    if (sessionStorage.getItem('peak:just-signed-in') !== '1') return;
    sessionStorage.removeItem('peak:just-signed-in');
    loadPreferences().then(() => {
      const target = startPage(getPreferences());
      if (pathname === '/dashboard' && target !== '/dashboard') navigate(target, { replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { localStorage.setItem(COLLAPSE_KEY, isSidebarCollapsed ? '1' : '0'); } catch { /* private mode */ }
  }, [isSidebarCollapsed]);

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-control focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-lg">
        Skip to content
      </a>
      <Sidebar
        isOpen={isMobileSidebarOpen}
        onClose={() => setIsMobileSidebarOpen(false)}
        collapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(c => !c)}
      />

      <div className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-300 ${isSidebarCollapsed ? 'lg:pl-[68px]' : 'lg:pl-64'}`}>
        <TopBar onOpenSidebar={() => setIsMobileSidebarOpen(true)} onOpenSearch={() => setSearchOpen(true)} />

        {/* Phones: 16px sides, room below for the tabs and the + button. Desktop: 24–32px sides. */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-[1200px] mx-auto overflow-x-hidden px-4 pt-4 pb-[calc(var(--bottom-tabs-height)+var(--safe-area-bottom)+5rem)] sm:px-6 sm:pt-6 lg:px-8 lg:pb-8 outline-none animate-fade-in"
        >
          {children}
        </main>
      </div>

      <MobileBottomNav />
      <QuickCreate />
      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}
