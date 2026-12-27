import { useState, useEffect } from 'react';
import { api, type Account } from '../api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { Mail, Plus, Trash2, RefreshCw, Play, Pause, User, CheckCircle2, AlertTriangle, Info, Server, Gauge } from 'lucide-react';
import { SendingPaceDialog } from '@/components/SendingPaceDialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ConfirmSheet, type ConfirmSheetProps } from '@/components/ui/confirm-sheet';
import { PageHeading, StatCard } from '@/components/PageHeader';

interface AccountsProps {
  requirePin?: (label: string, action: () => void) => void;
}

function apiOrigin(): string {
  try {
    return new URL(String(import.meta.env.VITE_API_URL || window.location.origin), window.location.href).origin;
  } catch {
    return window.location.origin;
  }
}

/** 90 -> "1.5 min", 45 -> "45 s" */
function formatGap(seconds?: number): string {
  const s = seconds ?? 0;
  return s >= 60 ? `${Math.round((s / 60) * 10) / 10} min` : `${s} s`;
}

export default function Accounts({ requirePin }: AccountsProps) {
  const [question, setQuestion] = useState<Omit<ConfirmSheetProps, 'open' | 'onOpenChange'> | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [editingName, setEditingName] = useState<Record<number, string>>({});
  const [pacingAccount, setPacingAccount] = useState<Account | null>(null);
  const [savingNameId, setSavingNameId] = useState<number | null>(null);

  // SMTP Form State
  const [showSmtpModal, setShowSmtpModal] = useState<boolean>(false);
  const [smtpEmail, setSmtpEmail] = useState<string>('');
  const [smtpHost, setSmtpHost] = useState<string>('');
  const [smtpPort, setSmtpPort] = useState<string>('587');
  const [smtpUser, setSmtpUser] = useState<string>('');
  const [smtpPass, setSmtpPass] = useState<string>('');
  const [smtpSecure, setSmtpSecure] = useState<boolean>(false);
  const [smtpDisplayName, setSmtpDisplayName] = useState<string>('');
  const [smtpTesting, setSmtpTesting] = useState<boolean>(false);
  // null = unknown yet; false = server has no Google OAuth keys
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);

  const loadAccounts = async () => {
    try {
      const data = await api.getAccounts();
      setAccounts(data);
      const names: Record<number, string> = {};
      data.forEach(a => {
        names[a.id] = a.display_name || '';
      });
      setEditingName(names);
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading accounts',
        description: e.message || 'Could not reach server.'
      });
    }
  };

  useEffect(() => {
    loadAccounts();
    api.getSettings()
      .then(s => {
        if (s.GOOGLE_OAUTH_CONFIGURED !== undefined) {
          setGoogleConfigured(s.GOOGLE_OAUTH_CONFIGURED === 'true');
        }
      })
      .catch(() => { /* leave unknown; the click will report the error */ });

    const handleMessage = (event: MessageEvent) => {
      // The result page is served by our API; ignore messages from other sites.
      if (event.origin !== window.location.origin && event.origin !== apiOrigin()) return;
      if (event.data?.type === 'GOOGLE_AUTH_SUCCESS') {
        toast({
          title: 'Gmail Connected!',
          description: `Connected ${event.data.email} successfully.`
        });
        loadAccounts();
      } else if (event.data?.type === 'GOOGLE_AUTH_ERROR') {
        toast({
          variant: 'destructive',
          title: 'Gmail Connection Failed',
          description: event.data.error || 'OAuth authorization failed.'
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleConnect = () => {
    const action = async () => {
      if (googleConfigured === false) {
        toast({
          variant: 'destructive',
          title: 'Gmail sign-in is not set up on this server',
          description: 'Use Connect SMTP with a Gmail app password instead (smtp.gmail.com, port 587). To enable this button, the server admin must add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
        });
        return;
      }
      // Open the window right away, while the click still counts as a user
      // action, so popup blockers allow it; point it at Google once we have the URL.
      const popup = window.open('', '_blank');
      try {
        setLoading(true);
        toast({
          title: 'Generating Google OAuth link...',
          description: 'Please complete the login in the new window.'
        });
        const res = await api.getAuthUrl();
        if (popup && !popup.closed) {
          popup.location.href = res.url;
        } else {
          window.location.href = res.url;
        }
        
        // Poll for updates every 3 seconds for 30 seconds
        let attempts = 0;
        const interval = setInterval(async () => {
          attempts++;
          await loadAccounts();
          if (attempts > 10) clearInterval(interval);
        }, 3000);
        
      } catch (e: any) {
        if (popup && !popup.closed) popup.close();
        const notConfigured = /not configured/i.test(e?.message || '');
        toast({
          variant: 'destructive',
          title: notConfigured ? 'Gmail sign-in is not set up on this server' : 'Connection failed',
          description: notConfigured
            ? 'Use Connect SMTP with a Gmail app password instead (smtp.gmail.com, port 587). To enable this button, the server admin must add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
            : e.message || 'Could not retrieve authentication link.'
        });
      } finally {
        setLoading(false);
      }
    };

    if (requirePin) {
      requirePin('connect new account', action);
    } else {
      action();
    }
  };

  const handleConnectSmtp = () => {
    const action = async () => {
      if (!smtpEmail || !smtpHost || !smtpUser || !smtpPass) {
        toast({
          variant: 'destructive',
          title: 'Missing fields',
          description: 'Please fill in all required fields (Email, Host, Username, Password).'
        });
        return;
      }
      try {
        setSmtpTesting(true);
        toast({
          title: 'Verifying SMTP connection...',
          description: 'Testing credentials and server connection.'
        });
        const res = await api.connectSmtp({
          email: smtpEmail,
          smtp_host: smtpHost,
          smtp_port: parseInt(String(smtpPort)) || 587,
          smtp_user: smtpUser,
          smtp_pass: smtpPass,
          smtp_secure: smtpSecure,
          display_name: smtpDisplayName || undefined
        });
        if (res.success) {
          toast({
            title: 'SMTP Account Connected',
            description: res.message || 'Successfully connected SMTP server.'
          });
          setShowSmtpModal(false);
          // Reset form
          setSmtpEmail('');
          setSmtpHost('');
          setSmtpPort('587');
          setSmtpUser('');
          setSmtpPass('');
          setSmtpSecure(false);
          setSmtpDisplayName('');
          loadAccounts();
        }
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'SMTP Connection failed',
          description: e.message || 'Could not connect to SMTP server.'
        });
      } finally {
        setSmtpTesting(false);
      }
    };

    if (requirePin) {
      requirePin('connect SMTP account', action);
    } else {
      action();
    }
  };

  const guarded = (label: string, action: () => void) => (requirePin ? requirePin(label, action) : action());

  const handleDelete = (id: number, email: string) => guarded('remove connected account', () => setQuestion({
    title: `Disconnect ${email}?`,
    message: 'Campaigns stop sending from it. You can connect it again later.',
    confirmLabel: 'Disconnect',
    onConfirm: async () => {
      await api.deleteAccount(id);
      toast({ title: 'Mailbox disconnected', description: email });
      loadAccounts();
    },
  }));

  const handleReset = (id: number, email: string) => guarded('reset account metrics', () => setQuestion({
    title: 'Set today’s count back to zero?',
    message: `${email} can then send its full daily amount again today. Your email provider still counts what was already sent, and going over its limit can block the mailbox for a day.`,
    confirmLabel: 'Reset count',
    destructive: false,
    onConfirm: async () => {
      await api.resetAccount(id);
      toast({ title: 'Today’s count is back to zero', description: email });
      loadAccounts();
    },
  }));

  const handleToggleStatus = (id: number, currentStatus: 'active' | 'paused') => {
    const action = async () => {
      try {
        if (currentStatus === 'active') {
          await api.pauseAccount(id);
          toast({
            title: 'Mailbox paused',
            description: 'It sends nothing until you resume it.'
          });
        } else {
          await api.resumeAccount(id);
          toast({
            title: 'Mailbox resumed',
            description: 'It takes its turn in campaigns again.'
          });
        }
        loadAccounts();
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'Error updating status',
          description: e.message
        });
      }
    };

    if (requirePin) {
      requirePin('change account status', action);
    } else {
      action();
    }
  };

  const handleSaveName = async (id: number) => {
    try {
      setSavingNameId(id);
      await api.updateDisplayName(id, editingName[id] || '');
      toast({
        title: 'Display name updated',
        description: `Emails will now show as "${editingName[id]}".`
      });
      loadAccounts();
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Error saving display name',
        description: e.message
      });
    } finally {
      setSavingNameId(null);
    }
  };

  const getInitials = (email: string) => {
    const username = email.split('@')[0];
    const parts = username.split(/[._-]/);
    return parts.map(p => p[0]?.toUpperCase() || '').join('').slice(0, 2) || email.slice(0, 2).toUpperCase();
  };

  const activeCount = accounts.filter(a => a.status === 'active').length;
  const pausedCount = accounts.filter(a => a.status === 'paused').length;
  const totalSentToday = accounts.reduce((sum, a) => sum + (a.daily_sent || 0), 0);

  return (
    <AppShell>
      <SEO
        title="Manage Senders - Peak Xender"
        description="Connect and configure rotating Gmail and SMTP accounts with automated daily caps and name personalization."
        noindex={true}
      />
      <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <PageHeading description="Connect Gmail or SMTP mailboxes and set each one's daily limit and pace." />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={handleConnect}
                disabled={loading}
              >
                <Mail className="h-4 w-4" />
                <span>Connect Gmail</span>
              </Button>
              <Button
                onClick={() => setShowSmtpModal(true)}
                disabled={loading}
                variant="outline"
              >
                <Server className="h-4 w-4" />
                <span>Connect SMTP</span>
              </Button>
            </div>
          </div>

          {/* Totals */}
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Mailboxes" value={accounts.length} icon={Mail} />
            <StatCard label="Sending" value={activeCount} hint={accounts.length - activeCount ? `${accounts.length - activeCount} paused` : 'All active'} icon={Play} tone="good" />
            <StatCard
              label="Sent today"
              value={totalSentToday}
              hint={`of ${accounts.filter(a => a.status === 'active').reduce((n, a) => n + (a.today_limit ?? a.daily_limit ?? 450), 0)} allowed`}
              icon={Gauge}
            />
          </div>

          {/* Info Banner */}
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex gap-3 text-xs text-foreground leading-relaxed shadow-sm">
            <Info className="h-5 w-5 shrink-0 text-link mt-0.5" />
            <div className="space-y-1.5">
              <p className="font-bold">How sending is shared</p>
              <p>
                Campaign emails take turns across all <strong>active</strong> mailboxes. Each mailbox follows its own pace:
                a gradual ramp-up while it is new, a random gap between emails, and its daily limit
                (Gmail allows about 500 a day; Google Workspace about 2,000). Use <strong>Pace</strong> on a mailbox to change these.
              </p>
            </div>
          </div>

          {/* Connected Senders List */}
          <Card className="rounded-xl border-0 bg-card shadow-none">
            <CardHeader className="border-b border-border/10 pb-4">
              <CardTitle className="text-base font-bold text-foreground">Connected Senders ({accounts.length})</CardTitle>
              <CardDescription className="text-xs">The name people see, and how fast each mailbox sends.</CardDescription>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border/10">
              {accounts.length === 0 ? (
                <div className="text-center p-12 text-muted-foreground text-xs space-y-2">
                  <Mail className="h-8 w-8 mx-auto opacity-30 text-muted-foreground" />
                  <p>No connected Gmail senders. Click "Connect Gmail Account" to link your first mailbox.</p>
                </div>
              ) : (
                accounts.map(acct => (
                  <div key={acct.id} className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors hover:bg-muted/10">
                    
                    {/* Left: Account Details */}
                    <div className="flex items-start gap-4">
                      <div className={`h-11 w-11 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border shadow-inner ${
                        acct.status === 'paused' 
                          ? 'bg-destructive/10 text-destructive border-destructive/20' 
                          : 'bg-primary/10 text-primary border-primary/20'
                      }`}>
                        {getInitials(acct.email)}
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs sm:text-sm text-foreground">{acct.email}</span>
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                            acct.type === 'smtp'
                              ? 'bg-primary/10 text-link border-primary/20'
                              : 'bg-warning/10 text-warning border-warning/20'
                          }`}>
                            {acct.type === 'smtp' ? 'SMTP' : 'GMAIL'}
                          </span>
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                            acct.status === 'active' 
                              ? 'bg-success/10 text-success border-success/20' 
                              : 'bg-destructive/10 text-destructive border-destructive/20'
                          }`}>
                            {acct.status.toUpperCase()}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {acct.daily_sent || 0} sent today 
                          {acct.last_reset ? ` · Reset: ${new Date(acct.last_reset).toLocaleDateString()}` : ''}
                          {acct.type === 'smtp' && ` · SMTP: ${acct.smtp_host}:${acct.smtp_port}`}
                        </p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Gauge className="h-3 w-3" />
                          Today's limit {acct.today_limit ?? acct.daily_limit ?? 450}
                          {acct.ramping && acct.ramp_day
                            ? ` of ${acct.daily_limit} · ramp day ${acct.ramp_day} of ${acct.ramp_days}`
                            : ''}
                          {` · ${acct.min_gap_seconds === acct.max_gap_seconds ? formatGap(acct.min_gap_seconds) : `${formatGap(acct.min_gap_seconds)}–${formatGap(acct.max_gap_seconds)}`} between emails`}
                        </p>
                        
                        {/* Display Name Input */}
                        <div className="flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          <input
                            type="text"
                            aria-label="Display name"
                            placeholder="Set display name (e.g. Sales Team)"
                            value={editingName[acct.id] || ''}
                            onChange={e => setEditingName({ ...editingName, [acct.id]: e.target.value })}
                            onKeyDown={e => e.key === 'Enter' && handleSaveName(acct.id)}
                            className="h-11 w-full min-w-0 max-w-56 rounded-control border border-input bg-muted px-3 text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:text-sm"
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleSaveName(acct.id)}
                            disabled={savingNameId === acct.id}
                          >
                            {savingNameId === acct.id ? 'Saving...' : 'Save'}
                          </Button>
                        </div>
                        {acct.display_name && (
                          <div className="break-words text-xs text-muted-foreground">
                            Sends as {acct.display_name} &lt;{acct.email}&gt;
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex flex-wrap items-center gap-2 self-end md:self-center">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPacingAccount(acct)}
                      >
                        <Gauge className="h-3.5 w-3.5" />
                        <span>Pace</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggleStatus(acct.id, acct.status)}
                      >
                        {acct.status === 'active' ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>Resume</span>
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleReset(acct.id, acct.email)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Reset count</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDelete(acct.id, acct.email)}
                        className="text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Disconnect</span>
                      </Button>
                    </div>

                  </div>
                ))
              )}
            </CardContent>
          </Card>
      </div>

      <SendingPaceDialog account={pacingAccount} onClose={() => setPacingAccount(null)} onSaved={loadAccounts} />

      {/* SMTP Configuration Dialog */}
      <Dialog open={showSmtpModal} onOpenChange={setShowSmtpModal}>
        <DialogContent className="sm:max-w-[480px] rounded-2xl border border-border/10 bg-background shadow-2xl p-6">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <Server className="h-5 w-5 text-primary" /> Connect Custom SMTP
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Add any custom SMTP mailbox (e.g. Outlook, SendGrid, Amazon SES, or custom domains) to your sender pool.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4 text-xs sm:text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">Display Name</label>
                <Input
                  placeholder="e.g. John Doe"
                  value={smtpDisplayName}
                  onChange={e => setSmtpDisplayName(e.target.value)}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">Sender Email*</label>
                <Input
                  type="email"
                  placeholder="e.g. john@yourdomain.com"
                  value={smtpEmail}
                  onChange={e => setSmtpEmail(e.target.value)}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <label className="text-xs font-bold text-muted-foreground">SMTP Host*</label>
                <Input
                  placeholder="e.g. smtp.mailgun.org"
                  value={smtpHost}
                  onChange={e => setSmtpHost(e.target.value)}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">Port*</label>
                <Input
                  placeholder="e.g. 587"
                  value={smtpPort}
                  onChange={e => {
                    const port = e.target.value.trim();
                    setSmtpPort(port);
                    if (port === '465') setSmtpSecure(true);
                    if (port === '587' || port === '25') setSmtpSecure(false);
                  }}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">SMTP Username*</label>
                <Input
                  placeholder="e.g. john@yourdomain.com"
                  value={smtpUser}
                  onChange={e => setSmtpUser(e.target.value)}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">SMTP Password*</label>
                <Input
                  type="password"
                  placeholder="••••••••"
                  value={smtpPass}
                  onChange={e => setSmtpPass(e.target.value)}
                  className="rounded-xl border-border/40 focus-visible:ring-primary h-10"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="smtp-secure"
                checked={smtpSecure}
                onChange={e => {
                  setSmtpSecure(e.target.checked);
                  // Keep the port in step: SSL/TLS means 465, STARTTLS means 587
                  if (e.target.checked && smtpPort === '587') setSmtpPort('465');
                  if (!e.target.checked && smtpPort === '465') setSmtpPort('587');
                }}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              <label htmlFor="smtp-secure" className="flex min-h-11 flex-1 cursor-pointer select-none items-center text-sm font-medium text-foreground">
                Use SSL/TLS (needed for port 465)
              </label>
            </div>
          </div>

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setShowSmtpModal(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              onClick={handleConnectSmtp}
              disabled={smtpTesting}
              className="w-full sm:w-auto"
            >
              {smtpTesting ? (
                <RefreshCw className="h-5 w-5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
              <span>{smtpTesting ? 'Checking…' : 'Check and save'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {question && <ConfirmSheet open onOpenChange={(open) => { if (!open) setQuestion(null); }} {...question} />}
    </AppShell>
  );
}
