import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type Account } from '../api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, MoreMenu, type RowAction } from '@/components/ui/list-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { UsageBar } from '@/components/ui/usage-bar';
import { showError, toast } from '@/hooks/use-toast';
import { AtSign, Gauge, Mail, MessageSquareReply, Pause, Play, RefreshCw, Server, ShieldCheck, Trash2 } from 'lucide-react';
import { MailboxSheet } from '@/components/MailboxSheet';
import { SendingPaceSheet } from '@/components/SendingPaceSheet';
import { SmtpSheet } from '@/components/SmtpSheet';
import { IncomingSheet } from '@/components/IncomingSheet';
import { openGoogleWindow } from '@/lib/googleWindow';
import { prepareConnectLink, takeConnectLink } from '@/lib/connectLink';
import { ConfirmSheet, type ConfirmSheetProps } from '@/components/ui/confirm-sheet';
import { PageHeader } from '@/components/PageHeader';
import { timeAgo } from '@/lib/time';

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

const limitOf = (a: Account) => a.today_limit ?? a.daily_limit ?? 450;

/** What the regular check found, and the way out of it. */
function problemOf(a: Account): { pill: string; text: string; action: string; stops: boolean } | null {
  if (a.check_problem === 'signin') return a.type === 'smtp'
    ? { pill: 'Can’t sign in', text: 'Your mail server no longer accepts the password. Connect it again with the new one. Its emails wait until then.', action: 'Reconnect', stops: true }
    : { pill: 'Can’t sign in', text: 'Google no longer lets Peak Xender use this mailbox. Its emails wait until you connect it again.', action: 'Reconnect', stops: true };
  if (a.check_problem === 'connection') return { pill: 'No connection', text: 'The last checks couldn’t reach this mailbox. It’s tried again by itself.', action: 'Check now', stops: false };
  if (a.check_problem === 'alias') return { pill: 'Check address', text: 'The address you chose to send from is gone from Gmail, so emails go out from the mailbox itself.', action: 'Choose address', stops: false };
  return null;
}

/** Replies to it aren't coming in, and what that means. */
function repliesMissing(a: Account): string | null {
  if (a.type !== 'smtp') return null;
  if (!a.receives) return 'Replies to this mailbox don’t come in here yet, so follow-ups also go to people who answered.';
  if (a.imap_problem === 'signin') return 'We can’t get in to read replies any more, so follow-ups also go to people who answered. The password may have changed.';
  if (a.imap_problem === 'connection') return 'The last checks for replies couldn’t reach the incoming server. It’s tried again by itself.';
  return null;
}

export default function Accounts({ requirePin }: AccountsProps) {
  const [question, setQuestion] = useState<Omit<ConfirmSheetProps, 'open' | 'onOpenChange'> | null>(null);
  const [params, setParams] = useSearchParams();
  /** Google's page is open: reload the list when we're back. */
  const atGoogle = useRef(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [pacingAccount, setPacingAccount] = useState<Account | null>(null);
  const [addressing, setAddressing] = useState<Account | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const [receiving, setReceiving] = useState<number | null>(null);

  const [showSmtp, setShowSmtp] = useState(false);
  // null = unknown yet; false = server has no Google OAuth keys
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);

  const loadAccounts = async () => {
    try {
      const data = await api.getAccounts();
      setAccounts(data);
      setLoaded(true);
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
          if (s.GOOGLE_OAUTH_CONFIGURED === 'true') prepareConnectLink();
        }
      })
      .catch(() => { /* leave unknown; the click will report the error */ });

    const handleMessage = (event: MessageEvent) => {
      // The result page is served by our API; ignore messages from other sites.
      if (event.origin !== window.location.origin && event.origin !== apiOrigin()) return;
      const { type, email, error } = event.data ?? {};
      if (type === 'GOOGLE_AUTH_SUCCESS') {
        toast({ title: 'Gmail connected', description: `${email} is ready to send.` });
        loadAccounts();
      } else if (type === 'GOOGLE_AUTH_ERROR') {
        toast({ variant: 'destructive', title: 'Gmail not connected', description: error });
      }
    };

    // Some browsers cut the tie between Google's window and this page, and
    // Back from Google brings this page back as it was: look again then.
    const backFromGoogle = () => {
      if (!atGoogle.current) return;
      atGoogle.current = false;
      setLoading(false);
      loadAccounts();
      prepareConnectLink();
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('focus', backFromGoogle);
    window.addEventListener('pageshow', backFromGoogle);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('focus', backFromGoogle);
      window.removeEventListener('pageshow', backFromGoogle);
    };
  }, []);

  // Phones connect in this same tab and come back with a note in the address.
  useEffect(() => {
    if (params.get('gmail') !== 'connected') return;
    toast({ title: 'Gmail connected', description: 'It’s ready to send.' });
    setParams({}, { replace: true });
  }, [params, setParams]);

  /** `email`: the mailbox to connect again, so Google needn't ask which one. */
  const handleConnect = (email?: string) => {
    const action = async () => {
      const notSetUp = () => toast({
        variant: 'destructive',
        title: 'Connect Gmail isn’t available yet',
        description: 'Use Connect SMTP with a Gmail app password instead.',
      });
      if (googleConfigured === false) { notSetUp(); return; }
      const google = openGoogleWindow();
      setLoading(true);
      try {
        atGoogle.current = google.go(await takeConnectLink(email));
      } catch (e) {
        google.close();
        const message = e instanceof Error ? e.message : '';
        if (/not configured/i.test(message)) notSetUp();
        else toast({ variant: 'destructive', title: 'Google didn’t open', description: message || 'Try again in a moment.' });
      }
      setLoading(false);
    };

    if (requirePin) {
      requirePin('connect new account', action);
    } else {
      action();
    }
  };

  const handleConnectSmtp = () => {
    const action = () => setShowSmtp(true);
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

  const handleCheck = async (acct: Account) => {
    setChecking(acct.id);
    try {
      const { problem } = await api.checkMailbox(acct.id);
      if (!problem) toast({ title: 'It works', description: `${acct.email} is connected.` });
      await loadAccounts();
    } catch (e) {
      showError(e);
    }
    setChecking(null);
  };

  const active = accounts.filter((a) => a.status === 'active');
  const sentToday = accounts.reduce((sum, a) => sum + (a.daily_sent || 0), 0);
  const allowed = active.reduce((n, a) => n + limitOf(a), 0);

  return (
    <AppShell>
      <SEO
        title="Sender Accounts"
        description="Your mailboxes, their addresses, limits and pace."
        noindex={true}
      />
      <div className="space-y-6">
        <PageHeader
          description={accounts.length > 0
            ? `${sentToday.toLocaleString()} of ${allowed.toLocaleString()} emails sent today. Campaigns take turns across your active mailboxes.`
            : 'The mailboxes your emails go out from.'}
          actions={(
            <>
              <Button onClick={() => handleConnect()} disabled={loading}><Mail className="h-4 w-4" />Connect Gmail</Button>
              <Button onClick={handleConnectSmtp} disabled={loading} variant="outline"><Server className="h-4 w-4" />Connect SMTP</Button>
            </>
          )}
        />

        {!loaded ? <SkeletonRows rows={3} /> : accounts.length === 0 ? (
          <EmptyState icon={Mail} title="No mailbox yet" description="Connect the Gmail you send from. For another provider, use Connect SMTP." action={<Button onClick={() => handleConnect()} disabled={loading}>Connect Gmail</Button>} />
        ) : (
          <ul className="space-y-4">
            {accounts.map((acct) => {
              const paused = acct.status !== 'active';
              const trouble = problemOf(acct);
              const from = acct.send_as || acct.email;
              const noReplies = trouble ? null : repliesMissing(acct);
              const status = <StatusPill status={paused ? 'paused' : trouble ? (trouble.stops ? 'failed' : 'risky') : 'active'} label={paused ? undefined : trouble?.pill} />;
              const actions: RowAction[] = [
                { label: 'Check now', icon: ShieldCheck, onSelect: () => handleCheck(acct) },
                ...(acct.type === 'smtp' ? [{ label: 'Set up replies', icon: MessageSquareReply, onSelect: () => setReceiving(acct.id) }] : []),
                { label: 'Reset today’s count', icon: RefreshCw, onSelect: () => handleReset(acct.id, acct.email) },
                { label: 'Disconnect', icon: Trash2, destructive: true, onSelect: () => handleDelete(acct.id, acct.email) },
              ];
              return (
                <li key={acct.id}>
                  <ListGroup>
                    <div className="flex items-start gap-3 p-4 pr-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="!text-base font-semibold text-foreground [overflow-wrap:anywhere]">{acct.email}</h2>
                        <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                          {acct.display_name || from !== acct.email ? `Sends as ${[acct.display_name, from !== acct.email && from].filter(Boolean).join(', ')}` : acct.type === 'smtp' ? `Through ${acct.smtp_host}` : 'Gmail'}
                        </p>
                        <div className="mt-2 sm:hidden">{status}</div>
                      </div>
                      <div className="-mt-1.5 flex items-center gap-1">
                        <div className="max-sm:hidden">{status}</div>
                        <MoreMenu actions={actions} label={`More for ${acct.email}`} />
                      </div>
                    </div>
                    {trouble && (
                      <div role="status" className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm text-foreground">{trouble.text}</p>
                        <Button size="sm" className="shrink-0" disabled={loading || checking === acct.id} onClick={() => (acct.check_problem === 'alias' ? setAddressing(acct) : acct.check_problem === 'connection' ? handleCheck(acct) : acct.type === 'smtp' ? handleConnectSmtp() : handleConnect(acct.email))}>{trouble.action}</Button>
                      </div>
                    )}
                    {noReplies && (
                      <div role="status" className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm text-foreground">{noReplies}</p>
                        <Button size="sm" variant="outline" className="shrink-0" onClick={() => setReceiving(acct.id)}>Set up replies</Button>
                      </div>
                    )}
                    <div className="space-y-2 p-4">
                      <UsageBar label="Sent today" used={acct.daily_sent || 0} limit={limitOf(acct)} />
                      <p className="text-sm text-muted-foreground">
                        {[
                          acct.ramping && acct.ramp_day ? `Warming up, day ${acct.ramp_day} of ${acct.ramp_days}` : null,
                          `${acct.min_gap_seconds === acct.max_gap_seconds ? formatGap(acct.min_gap_seconds) : `${formatGap(acct.min_gap_seconds)} to ${formatGap(acct.max_gap_seconds)}`} between emails`,
                          acct.reply_to ? `answers go to ${acct.reply_to}` : null,
                        ].filter(Boolean).join(', ')}
                      </p>
                      <p className="text-sm text-muted-foreground">{checking === acct.id ? 'Checking the connection…' : acct.checked_at ? `Connection checked ${timeAgo(acct.checked_at)}` : 'Connection not checked yet'}</p>
                    </div>
                    <div className="flex flex-wrap gap-2 p-4">
                      <Button size="sm" variant="outline" onClick={() => setAddressing(acct)}><AtSign className="h-4 w-4" />Name and addresses</Button>
                      <Button size="sm" variant="outline" onClick={() => setPacingAccount(acct)}><Gauge className="h-4 w-4" />Pace</Button>
                      <Button size="sm" variant="outline" onClick={() => handleToggleStatus(acct.id, acct.status)}>
                        {paused ? <><Play className="h-4 w-4" />Resume</> : <><Pause className="h-4 w-4" />Pause</>}
                      </Button>
                    </div>
                  </ListGroup>
                </li>
              );
            })}
          </ul>
        )}
        {accounts.length > 0 && <p className="text-sm text-muted-foreground">Each mailbox is checked every few hours. If one stops working, its emails wait here until you reconnect it.</p>}
      </div>

      <MailboxSheet account={addressing} accounts={accounts} onClose={() => setAddressing(null)} onSaved={loadAccounts} />
      <SendingPaceSheet account={pacingAccount} onClose={() => setPacingAccount(null)} onSaved={loadAccounts} />

      <SmtpSheet open={showSmtp} onOpenChange={setShowSmtp} onConnected={async (id, replies) => { await loadAccounts(); if (!replies) setReceiving(id); }} />
      <IncomingSheet account={accounts.find((a) => a.id === receiving) ?? null} onClose={() => setReceiving(null)} onSaved={loadAccounts} />
      {question && <ConfirmSheet open onOpenChange={(open) => { if (!open) setQuestion(null); }} {...question} />}
    </AppShell>
  );
}
