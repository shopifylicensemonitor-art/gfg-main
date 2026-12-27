import { useState, useEffect, useRef } from 'react';
import { Bell, Search, ChevronDown, User, LogOut, Settings, Menu, ShieldAlert, CheckCircle2, Download, X, Copy } from 'lucide-react';
import { api, type LogItem } from '@/api';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { toast } from '@/hooks/use-toast';
import { navigateToRoute } from '@/lib/router';
import { useLocation } from 'react-router-dom';
import { findNavItem } from '@/lib/navigation';
import { loadCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { timeAgo } from '@/lib/time';
import { useLargeTitle } from '@/hooks/useLargeTitle';
import { cn } from '@/lib/utils';
import { UserPhoto } from '@/components/UserPhoto';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';

/** Newest entry cleared from the bell, so it doesn't come back with the next check. */
const CLEARED_KEY = 'bell_cleared_to';
const didFail = (log: LogItem) => log.status === 'failed' || log.status === 'error';

function whatHappened(log: LogItem) {
  if (didFail(log)) return log.reason || 'No reason given';
  if (log.status === 'retry') return `Didn’t go out yet: ${log.reason || 'no reason given'}`;
  if (log.status === 'sent') return log.campaign_name ? `Sent, ${log.campaign_name}` : 'Sent';
  if (log.status === 'replied') return 'You replied';
  return log.message || log.status;
}

interface TopBarProps {
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
}

export function TopBar({ onOpenSidebar, onOpenSearch }: TopBarProps) {
  const { pathname } = useLocation();
  const { scrolled, titleGone } = useLargeTitle();
  const pageTitle = findNavItem(pathname)?.label ?? findNavItem('/' + pathname.split('/')[1])?.label ?? 'Peak Xender';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [recentLogs, setRecentLogs] = useState<LogItem[]>([]);
  const [selectedNotification, setSelectedNotification] = useState<LogItem | null>(null);
  // The badge counts real problems only.
  const unreadCount = recentLogs.filter(didFail).length;

  const [user, setUser] = useState<CurrentUser | null>(null);
  const { canInstall, install } = usePWAInstall();

  const handleInstall = async () => {
    const accepted = await install();
    if (accepted) {
      toast({
        title: 'Installed',
        description: 'Peak Xender is on your home screen.'
      });
    }
  };

  const notificationsRef = useRef<HTMLDivElement>(null);
  const dismissed = useRef(new Set<number>());
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const fetchUser = async () => {
    try {
      setUser(await loadCurrentUser());
    } catch (err) {
      console.error('Error fetching current user:', err);
    }
  };

  useEffect(() => {
    fetchUser();
  }, []);

  useEffect(() => {
    // Load recent logs to display as notifications
    const fetchLogs = async () => {
      try {
        const logs = await api.getRecentLogs(5);
        const clearedTo = Number(localStorage.getItem(CLEARED_KEY)) || 0;
        setRecentLogs((logs || []).filter((l) => l.id > clearedTo && !dismissed.current.has(l.id)));
      } catch (err) {
        console.error('Error fetching notifications logs:', err);
      }
    };
    fetchLogs();
    // Poll every 30 seconds for live notifications
    const interval = setInterval(fetchLogs, 30000);
    return () => clearInterval(interval);
  }, []);

  // Close menus with a click outside or Escape
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setShowNotifications(false);
      setShowProfileMenu(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleOpenProfile = () => {
    setShowProfileMenu(false);
    navigateToRoute('/account');
  };

  const handleOpenSettings = () => {
    setShowProfileMenu(false);
    navigateToRoute('/settings');
  };

  const handleSignOut = async () => {
    await api.logout();
    navigateToRoute('/login', { replace: true });
  };

  const handleClearNotifications = () => {
    localStorage.setItem(CLEARED_KEY, String(Math.max(0, ...recentLogs.map((l) => l.id))));
    setRecentLogs([]);
  };

  const handleRemoveNotification = (id: number) => {
    dismissed.current.add(id);
    setRecentLogs(prev => prev.filter(l => l.id !== id));
  };

  /** An entry of a campaign opens that campaign; anything else shows its details here. */
  const openNotification = (log: LogItem) => {
    setShowNotifications(false);
    if (log.campaign_id && log.campaign_name) navigateToRoute(`/campaigns/${log.campaign_id}?tab=activity`);
    else setSelectedNotification(log);
  };

  const copyDetails = async (log: LogItem) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(log, null, 2));
      toast({ title: 'Details copied' });
    } catch {
      toast({ title: 'Couldn’t copy the details', variant: 'destructive' });
    }
  };

  return (
    <>
    <header className="sticky top-0 z-50 flex h-14 lg:h-16 w-full items-center justify-between gap-2 border-b px-2 transition-colors sm:px-6" style={{ backgroundColor: scrolled ? 'hsl(var(--background))' : 'transparent', borderColor: scrolled ? 'hsl(var(--border))' : 'transparent' }}>
      {/* Left side: Hamburger menu & Search */}
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3">
        <button
          onClick={onOpenSidebar}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Phones: the page you're on */}
        <span aria-hidden={!titleGone} className={cn('min-w-0 truncate text-base font-semibold text-foreground transition-opacity duration-150 sm:hidden', !titleGone && 'opacity-0')}>{pageTitle}</span>

        {/* Tablet and up: a search box that opens the search dialog */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden h-10 w-full max-w-xs items-center gap-2 rounded-full bg-muted px-4 text-sm text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex md:max-w-sm"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate text-left">Search campaigns, contacts…</span>
          <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 text-xs font-medium md:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>

      {/* Right side: Notifications, Profile */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-3">
        {/* Phones: search icon */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:h-10 md:w-10 sm:hidden"
        >
          <Search className="h-5 w-5" />
        </button>
        {canInstall && (
          <button
            onClick={handleInstall}
            className="flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-link transition-colors hover:bg-primary/20"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Install app</span>
            <span className="sm:hidden">Install</span>
          </button>
        )}

        {/* Notification Bell */}
        <div className="relative" ref={notificationsRef}>
          <button
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowProfileMenu(false);
            }}
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} failed` : 'Notifications'}
            aria-expanded={showNotifications}
            className="relative flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:h-10 md:w-10 transition-colors"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive-fill px-1 text-xs font-semibold text-white ring-2 ring-background">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div className="fixed inset-x-2 top-[calc(3.5rem+var(--safe-area-top))] rounded-xl border border-border bg-card p-2 shadow-2xl z-[100] animate-card-enter sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96">
              <div className="flex min-h-11 items-center justify-between border-b border-border pl-3">
                <span className="text-sm font-semibold text-foreground">Recent activity</span>
                {recentLogs.length > 0 && <Button variant="link" size="sm" onClick={handleClearNotifications}>Clear all</Button>}
              </div>
              {recentLogs.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing new.</p>
              ) : (
                <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto sm:max-h-96">
                  {recentLogs.map((log) => (
                    <li key={log.id} className="flex items-start">
                      <button
                        type="button"
                        onClick={() => openNotification(log)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 rounded-control px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {log.status === 'sent' || log.status === 'replied' ? (
                          <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <ShieldAlert aria-hidden="true" className={cn('mt-0.5 h-4 w-4 shrink-0', didFail(log) ? 'text-destructive' : 'text-warning')} />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">{log.recipient_email || 'Peak Xender'}</span>
                          <span className="line-clamp-2 text-xs text-muted-foreground">{whatHappened(log)}</span>
                          <span className="block text-xs text-muted-foreground">{timeAgo(log.created_at)}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveNotification(log.id)}
                        aria-label={`Dismiss ${log.recipient_email || 'this entry'}`}
                        className="m-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* User Profile */}
        <div className="relative" ref={profileMenuRef}>
          <button
            onClick={() => {
              setShowProfileMenu(!showProfileMenu);
              setShowNotifications(false);
            }}
            aria-label="Your account menu"
            aria-expanded={showProfileMenu}
            className="flex h-11 items-center gap-2 rounded-full px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {user ? (
              <>
                <UserPhoto name={user.name} src={user.picture} />
                <span className="hidden text-xs font-semibold text-foreground md:block truncate max-w-[100px]">
                  {user.name}
                </span>
              </>
            ) : (
              <div className="h-8 w-8 rounded-full bg-muted animate-pulse shrink-0" />
            )}
            <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
          </button>

          {/* Profile Dropdown Menu */}
          {showProfileMenu && (
            <div className="absolute right-0 mt-2 w-60 rounded-xl border border-border bg-card p-1.5 shadow-2xl z-[100] animate-card-enter">
              <div className="border-b border-border px-3 py-2 pb-2 mb-1">
                <p className="text-sm font-semibold text-foreground truncate">{user?.name || 'Your account'}</p>
                <p className="text-xs text-muted-foreground truncate">{user?.email || ''}</p>
              </div>
              <div className="space-y-0.5">
                <button
                  onClick={handleOpenProfile}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <User className="h-4 w-4" />
                  <span>Your account</span>
                </button>
                <button
                  onClick={handleOpenSettings}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <Settings className="h-4 w-4" />
                  <span>Settings</span>
                </button>
                <button
                  onClick={handleSignOut}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>

      {/* Outside the header: its blur would trap fixed elements inside the 56px bar. */}
      <Sheet
        open={Boolean(selectedNotification)}
        onOpenChange={(open) => { if (!open) setSelectedNotification(null); }}
        title={selectedNotification && didFail(selectedNotification) ? 'This email didn’t go out' : 'What happened'}
        desktop="center"
        footer={selectedNotification && <Button variant="outline" onClick={() => copyDetails(selectedNotification)}><Copy /> Copy details</Button>}
      >
        {selectedNotification && (
          <dl className="space-y-3 text-sm">
            {[
              ['To', selectedNotification.recipient_email],
              ['From', selectedNotification.sender_email],
              ['When', new Date(selectedNotification.created_at).toLocaleString()],
              ['What happened', whatHappened(selectedNotification)],
            ].filter(([, value]) => value).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Sheet>
    </>
  );
}
