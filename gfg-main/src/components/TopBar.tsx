import { useState, useEffect, useRef } from 'react';
import { Bell, Search, ChevronDown, User, Lock, Settings, Menu, ShieldAlert, CheckCircle2, Download, X, Copy, FileText, Check } from 'lucide-react';
import { api, type LogItem } from '@/api';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { toast } from '@/hooks/use-toast';
import { navigateToRoute } from '@/lib/router';
import { useLocation } from 'react-router-dom';
import { findNavItem } from '@/lib/navigation';
import { loadCurrentUser, type CurrentUser } from '@/lib/currentUser';

interface TopBarProps {
  onOpenSidebar: () => void;
  onOpenSearch: () => void;
}

export function TopBar({ onOpenSidebar, onOpenSearch }: TopBarProps) {
  const { pathname } = useLocation();
  const pageTitle = findNavItem(pathname)?.label ?? findNavItem('/' + pathname.split('/')[1])?.label ?? 'Peak Xender';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [recentLogs, setRecentLogs] = useState<LogItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedNotification, setSelectedNotification] = useState<LogItem | null>(null);
  const [copiedLog, setCopiedLog] = useState(false);

  const [user, setUser] = useState<CurrentUser | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    ADMIN_EMAIL: '',
    TRACKING_BASE_URL: '',
    SCHEDULER_BATCH_SIZE: '',
    DAILY_LIMIT_DEFAULT: '',
  });
  const [schedulerEnabled, setSchedulerEnabled] = useState<boolean | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [adminFromEnv, setAdminFromEnv] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const { canInstall, install } = usePWAInstall();

  const handleInstall = async () => {
    const accepted = await install();
    if (accepted) {
      toast({
        title: '🎉 Installed!',
        description: 'Peak Xender has been added to your home screen.'
      });
    }
  };

  const notificationsRef = useRef<HTMLDivElement>(null);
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
        setRecentLogs(logs || []);
        // The badge counts real problems only: failed sends.
        setUnreadCount(logs.filter(l => l.status === 'failed' || l.status === 'error').length);
      } catch (err) {
        console.error('Error fetching notifications logs:', err);
      }
    };
    fetchLogs();
    // Poll every 30 seconds for live notifications
    const interval = setInterval(fetchLogs, 30000);
    return () => clearInterval(interval);
  }, []);

  // Close menus when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getInitials = (name: string) => {
    if (!name) return 'A';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  };

  const handleOpenProfile = () => {
    setShowProfileMenu(false);
    navigateToRoute('/account');
  };

  const handleOpenSettings = async () => {
    setShowProfileMenu(false);
    setShowSettingsModal(true);
    try {
      const s = await api.getSettings();
      setSchedulerEnabled(s.SCHEDULER_ENABLED === 'true');
      setIsPlatformAdmin(s.IS_ADMIN === 'true');
      setAdminFromEnv(s.ADMIN_EMAIL_FROM_ENV === 'true');
      setSettingsForm({
        ADMIN_EMAIL: s.ADMIN_EMAIL || '',
        TRACKING_BASE_URL: s.TRACKING_BASE_URL || '',
        SCHEDULER_BATCH_SIZE: String(s.SCHEDULER_BATCH_SIZE || ''),
        DAILY_LIMIT_DEFAULT: String(s.DAILY_LIMIT_DEFAULT || ''),
      });
    } catch (err) {
      console.error('Failed to load system configurations:', err);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      // Platform fields go only from admins; the server refuses them otherwise.
      await api.updateSettings(isPlatformAdmin
        ? {
            ...(adminFromEnv ? {} : { ADMIN_EMAIL: settingsForm.ADMIN_EMAIL }),
            TRACKING_BASE_URL: settingsForm.TRACKING_BASE_URL,
            SCHEDULER_BATCH_SIZE: settingsForm.SCHEDULER_BATCH_SIZE,
            DAILY_LIMIT_DEFAULT: settingsForm.DAILY_LIMIT_DEFAULT,
          }
        : { DAILY_LIMIT_DEFAULT: settingsForm.DAILY_LIMIT_DEFAULT });
      toast({
        title: 'Success',
        description: 'Settings saved.'
      });
      setShowSettingsModal(false);
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err.message || 'Failed to save settings.',
        variant: 'destructive'
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSignOut = async () => {
    await api.logout();
    navigateToRoute('/login', { replace: true });
  };

  const handleClearNotifications = () => {
    setRecentLogs([]);
    setUnreadCount(0);
    toast({ title: 'Cleared', description: 'All notifications cleared.' });
  };

  const handleRemoveNotification = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentLogs(prev => prev.filter(l => l.id !== id));
    setUnreadCount(prev => Math.max(0, prev - 1));
  };

  return (
    <>
    <header className="sticky top-0 z-50 flex h-14 lg:h-16 w-full items-center justify-between gap-2 border-b border-border bg-background/80 px-2 sm:px-6 backdrop-blur-md">
      {/* Left side: Hamburger menu & Search */}
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3">
        <button
          onClick={onOpenSidebar}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Phones: the page you're on */}
        <span className="min-w-0 truncate text-base font-semibold text-foreground sm:hidden">{pageTitle}</span>

        {/* Tablet and up: a search box that opens the search dialog */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden h-10 w-full max-w-xs items-center gap-2 rounded-control border border-border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex md:max-w-sm"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate text-left">Search campaigns, contacts…</span>
          <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium md:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>

      {/* Right side: Notifications, Profile */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-3">
        {/* Phones: search icon */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          className="flex h-10 w-10 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground sm:hidden"
        >
          <Search className="h-5 w-5" />
        </button>
        {canInstall && (
          <button
            onClick={handleInstall}
            className="flex items-center gap-1.5 rounded-full bg-primary/10 text-primary hover:bg-primary/20 px-3 py-1.5 text-xs font-semibold border border-primary/20 transition-all hover:scale-[1.02]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Install App</span>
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
            className="relative flex h-10 w-10 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white ring-2 ring-background">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div className="fixed inset-x-2 top-[calc(3.5rem+var(--safe-area-top))] rounded-xl border border-border bg-card p-2 shadow-2xl z-[100] animate-card-enter sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80">
              <div className="flex items-center justify-between border-b border-border px-3 py-2 pb-2">
                <span className="text-xs font-bold text-foreground">Recent Activity</span>
                {unreadCount > 0 && (
                  <button 
                    onClick={handleClearNotifications}
                    className="text-[10px] font-medium text-primary hover:underline"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto py-1">
                {recentLogs.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                    No active notifications.
                  </div>
                ) : (
                  recentLogs.map((log) => (
                    <div
                      key={log.id}
                      onClick={() => {
                        setSelectedNotification(log);
                        setShowNotifications(false);
                      }}
                      className="group flex items-start justify-between gap-2 border-b border-border/40 px-3 py-2 text-left hover:bg-muted/50 cursor-pointer transition-colors last:border-b-0"
                    >
                      <div className="flex gap-2.5 min-w-0">
                        <div className="mt-0.5 shrink-0">
                          {log.status === 'sent' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <ShieldAlert className="h-4 w-4 text-rose-500" />
                          )}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-[11px] font-medium text-foreground truncate">
                            {log.recipient_email || 'System Log'}
                          </span>
                          <span className="text-[10px] text-muted-foreground line-clamp-2">
                            {log.message || (log.status === 'sent' ? 'Email sent successfully' : 'Delivery failed')}
                          </span>
                          <span className="text-[9px] text-muted-foreground/50 mt-0.5">
                            {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={(e) => handleRemoveNotification(log.id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground/60 hover:text-foreground hover:bg-muted rounded-md transition-all shrink-0"
                        title="Dismiss notification"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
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
            className="flex h-10 items-center gap-2 rounded-control px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {user ? (
              <>
                <div className="h-8 w-8 rounded-full overflow-hidden shadow-sm ring-1 ring-border shrink-0">
                  {user.picture ? (
                    <img src={user.picture} alt={user.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center text-[11px] font-bold text-white">
                      {getInitials(user.name)}
                    </div>
                  )}
                </div>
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
            <div className="absolute right-0 mt-2 w-48 rounded-xl border border-border bg-card p-1.5 shadow-2xl z-[100] animate-card-enter">
              <div className="border-b border-border px-3 py-2 pb-2 mb-1">
                <p className="text-xs font-bold text-foreground truncate">{user?.name || 'Your account'}</p>
                <p className="text-[9px] text-muted-foreground truncate">{user?.email || ''}</p>
              </div>
              <div className="space-y-0.5">
                <button
                  onClick={handleOpenProfile}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>Your account</span>
                </button>
                <button
                  onClick={handleOpenSettings}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Settings</span>
                </button>
                <button
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-500 hover:bg-rose-500/10 transition-colors"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* System Settings Modal — With Scrollable Container to prevent Top Cutoff */}
    </header>

    {/* Pop-ups live outside the header: its blur would trap fixed elements inside the 56px bar. */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex justify-center z-[100] overflow-y-auto p-4 sm:p-6 animate-in fade-in duration-200" role="dialog" aria-modal="true">
          <div className="my-auto bg-card text-card-foreground border border-border shadow-2xl rounded-2xl p-6 max-w-md w-full animate-in zoom-in-95 duration-200">
            <h3 className="text-lg font-bold tracking-tight mb-1">Settings</h3>
            <p className="text-xs text-muted-foreground mb-4">{isPlatformAdmin ? 'Your sending defaults, plus platform settings (admins only).' : 'Your sending defaults.'}</p>
            {isPlatformAdmin && <div className={`rounded-2xl border p-4 mb-4 ${schedulerEnabled === null ? 'bg-muted/30 border-border text-muted-foreground' : schedulerEnabled ? 'bg-success/10 border-success/30 text-foreground' : 'bg-warning/10 border-warning/30 text-foreground'}`}>
              <p className="text-xs font-semibold uppercase tracking-wide">Background Scheduler</p>
              <p className="mt-1 text-[11px] leading-5">
                {schedulerEnabled === null
                  ? 'Loading scheduler status…'
                  : schedulerEnabled
                    ? 'Scheduler is enabled on this server. Campaign launch actions may proceed.'
                    : 'Scheduler is disabled on this server. Launch actions will still attempt immediate backend processing when used.'
                }
              </p>
            </div>}
            <form onSubmit={handleSaveSettings} className="space-y-4">
              {isPlatformAdmin && (<>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Platform admin emails</label>
                <input
                  type="text"
                  placeholder="you@example.com, partner@example.com"
                  disabled={adminFromEnv}
                  value={settingsForm.ADMIN_EMAIL}
                  onChange={e => setSettingsForm({ ...settingsForm, ADMIN_EMAIL: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-input bg-muted focus:border-primary focus:ring-1 focus:ring-primary/50 focus:outline-none"
                />
                <span className="text-[10px] text-muted-foreground/60">{adminFromEnv ? 'Set by ADMIN_EMAIL on the server; change it there.' : 'These addresses can open the admin area and change platform settings. Anyone can still sign up.'}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Tracking Base URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://mailflow.onrender.com"
                  value={settingsForm.TRACKING_BASE_URL}
                  onChange={e => setSettingsForm({ ...settingsForm, TRACKING_BASE_URL: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-input bg-muted focus:border-primary focus:ring-1 focus:ring-primary/50 focus:outline-none"
                />
                <span className="text-[10px] text-muted-foreground/60">External address used for link redirection and pixel open-tracking callbacks.</span>
              </div>

              <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Scheduler Batch Size</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    value={settingsForm.SCHEDULER_BATCH_SIZE}
                    onChange={e => setSettingsForm({ ...settingsForm, SCHEDULER_BATCH_SIZE: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-input bg-muted focus:border-primary focus:ring-1 focus:ring-primary/50 focus:outline-none"
                  />
              </div>
              </>)}
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Default daily limit per new mailbox</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={settingsForm.DAILY_LIMIT_DEFAULT}
                    onChange={e => setSettingsForm({ ...settingsForm, DAILY_LIMIT_DEFAULT: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-input bg-muted focus:border-primary focus:ring-1 focus:ring-primary/50 focus:outline-none"
                  />
                </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-4 py-2 text-xs font-medium rounded-xl border border-input hover:bg-muted text-foreground transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary text-primary-foreground hover:bg-primary/95 transition disabled:opacity-50"
                >
                  {savingSettings ? 'Saving…' : 'Save settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Notification Detail Dialog Modal */}
      {selectedNotification && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex justify-center z-[100] overflow-y-auto p-4 sm:p-6 animate-in fade-in duration-200" role="dialog" aria-modal="true">
          <div className="my-auto bg-card text-card-foreground border border-border shadow-2xl rounded-2xl p-6 max-w-lg w-full animate-in zoom-in-95 duration-200 space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                {selectedNotification.status === 'sent' ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Sent Successfully
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-500 border border-rose-500/20">
                    <ShieldAlert className="h-3.5 w-3.5" /> Issue / Failure
                  </span>
                )}
              </div>
              <button
                onClick={() => setSelectedNotification(null)}
                className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <h3 className="text-base font-bold text-foreground">Notification Details</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Logged at {new Date(selectedNotification.created_at).toLocaleString()}
              </p>
            </div>

            <div className="space-y-3 bg-muted/20 p-3.5 rounded-xl border border-border/50 text-xs">
              <div>
                <span className="font-semibold text-muted-foreground block text-[10px] uppercase tracking-wider">Recipient / Entity</span>
                <span className="font-mono font-medium text-foreground">{selectedNotification.recipient_email || 'System Process'}</span>
              </div>

              <div>
                <span className="font-semibold text-muted-foreground block text-[10px] uppercase tracking-wider">Message Content</span>
                <p className="font-mono text-xs bg-background p-2.5 rounded-lg border border-border text-foreground leading-relaxed whitespace-pre-wrap break-words mt-1">
                  {selectedNotification.message || (selectedNotification.status === 'sent' ? 'Email sent successfully via account pool.' : 'Delivery attempt failed.')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                <div>
                  <span className="text-muted-foreground">Log ID:</span> <span className="font-mono font-semibold">#{selectedNotification.id}</span>
                </div>
                {selectedNotification.campaign_id && (
                  <div>
                    <span className="text-muted-foreground">Campaign ID:</span> <span className="font-mono font-semibold">#{selectedNotification.campaign_id}</span>
                  </div>
                )}
                {selectedNotification.account_id && (
                  <div>
                    <span className="text-muted-foreground">Account ID:</span> <span className="font-mono font-semibold">#{selectedNotification.account_id}</span>
                  </div>
                )}
                {selectedNotification.queue_id && (
                  <div>
                    <span className="text-muted-foreground">Queue ID:</span> <span className="font-mono font-semibold">#{selectedNotification.queue_id}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(selectedNotification, null, 2));
                  setCopiedLog(true);
                  setTimeout(() => setCopiedLog(false), 2000);
                  toast({ title: 'Copied', description: 'Log details copied to clipboard.' });
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-input hover:bg-muted text-foreground transition"
              >
                {copiedLog ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLog ? 'Copied Details' : 'Copy Log JSON'}</span>
              </button>

              <button
                onClick={() => setSelectedNotification(null)}
                className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-primary text-primary-foreground hover:bg-primary/95 transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
