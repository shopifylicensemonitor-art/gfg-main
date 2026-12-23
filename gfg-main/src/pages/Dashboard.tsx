import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, AtSign, Clock, Eye, Inbox, MousePointerClick, Pause, Play, Plus, RefreshCw, Send, SlidersHorizontal, XCircle } from 'lucide-react';
import { api, type DashboardCampaign, type DashboardData } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { SetupChecklist } from '@/components/dashboard/SetupChecklist';
import { WeekChart } from '@/components/dashboard/WeekChart';
import { attentionItems, type AttentionItem } from '@/components/dashboard/attention';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { SkeletonRows, SkeletonTiles } from '@/components/ui/skeleton';
import { StatGrid, StatTile } from '@/components/ui/stat-tile';
import { StatusPill } from '@/components/ui/status-pill';
import { toast } from '@/hooks/use-toast';
import { useCurrentUser } from '@/lib/currentUser';
import { dashboardLayout, setPreference, usePreferences } from '@/lib/preferences';
import { timeAgo } from '@/lib/time';
import { cn } from '@/lib/utils';

const REFRESH_MS = 30_000;

function greeting(hour = new Date().getHours()) {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const showError = (e: unknown) => toast({ variant: 'destructive', title: 'That didn’t work', description: errorText(e) });

function Section({ title, link, children }: { title: string; link?: { label: string; to: string }; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {link && <Link to={link.to} className="-my-3 flex items-center py-1 text-sm font-medium text-link hover:underline">{link.label}</Link>}
      </div>
      {children}
    </section>
  );
}

function Progress({ value, label, muted }: { value: number; label: string; muted?: boolean }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full', muted ? 'bg-muted-foreground/50' : 'bg-primary')} style={{ width: `${value}%` }} />
    </div>
  );
}

/** Sections that share a row on a computer, and how wide each one is. */
const LISTS = ['campaigns', 'senders', 'latest'];
function sideBySide(a: string, b: string | undefined): string | null {
  if (!b) return null;
  if (LISTS.includes(a) && LISTS.includes(b)) return 'lg:grid-cols-2';
  if (a === 'chart' && b === 'latest') return 'lg:grid-cols-[3fr_2fr]';
  if (a === 'latest' && b === 'chart') return 'lg:grid-cols-[2fr_3fr]';
  return null;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const me = useCurrentUser();
  const prefs = usePreferences();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getDashboardData());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  // Keep it fresh while you're looking at it, and catch up when you come back.
  useEffect(() => {
    load();
    const refresh = () => { if (!document.hidden) load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  /** Runs a button's action, refreshes the page either way, then says what happened. */
  const run = async (id: string, action: () => Promise<string>) => {
    setBusy(id);
    let say: () => void;
    try {
      const done = await action();
      say = () => toast({ title: done });
    } catch (e) {
      say = () => showError(e);
    }
    await load();
    setBusy(null);
    say();
  };

  const toggleCampaign = (c: DashboardCampaign) => run(`campaign-${c.id}`, async () => {
    if (c.status === 'sending') {
      await api.pauseCampaign(c.id);
      return `${c.name} paused`;
    }
    await api.resumeCampaign(c.id);
    return `${c.name} resumed`;
  });

  const applyFix = ({ id, fix }: AttentionItem) => {
    if ('to' in fix) return navigate(fix.to);
    return run(id, async () => {
      if ('resumeMailbox' in fix) {
        await api.resumeAccount(fix.resumeMailbox);
        return 'Mailbox resumed';
      }
      const r = await api.retryProcessing(fix.retryCampaign);
      if (r.sent) return `${count(r.sent, 'email')} sent`;
      throw new Error(r.send_error || r.processing_error || 'Nothing was ready to go out. It’s tried again automatically.');
    });
  };

  const attention = data ? attentionItems(data) : [];
  const setup = data && !prefs.setup_hidden && Object.values(data.setup).includes(false) ? data.setup : null;

  /** "Needs attention" when all is well, and empty lists while the checklist stands in for them. */
  const isHidden = (id: string, d: DashboardData) => {
    if (id === 'attention') return attention.length === 0;
    if (!setup) return false;
    return (id === 'campaigns' && d.progress.length === 0)
      || (id === 'senders' && d.senders.length === 0)
      || (id === 'latest' && d.latest.length === 0)
      || (id === 'chart' && d.daily.every((day) => !day.sent && !day.failed));
  };

  const render = (id: string, d: DashboardData): ReactNode => {
    switch (id) {
      case 'today': {
        const today = d.daily[d.daily.length - 1];
        const sending = d.progress.filter((c) => c.status === 'sending').length;
        const room = d.stats.room_today ? `room for ${d.stats.room_today.toLocaleString()} more` : 'today’s limit is used up';
        return (
          <Section key={id} title="Today">
            <StatGrid>
              <StatTile label="Sent today" value={today.sent.toLocaleString()} hint={d.senders.length ? room : undefined} icon={Send} onClick={() => navigate('/logs')} />
              <StatTile label="Replies" value={d.stats.unread_replies.toLocaleString()} hint="unread" icon={Inbox} tone={d.stats.unread_replies ? 'good' : 'default'} onClick={() => navigate('/inbox')} />
              <StatTile label="Waiting in queue" value={d.stats.pending.toLocaleString()} hint={sending ? `${count(sending, 'campaign')} sending` : 'nothing sending'} icon={Clock} onClick={() => navigate('/campaigns')} />
              <StatTile label="Failed today" value={today.failed.toLocaleString()} icon={XCircle} tone={today.failed ? 'bad' : 'default'} onClick={() => navigate('/logs')} />
            </StatGrid>
          </Section>
        );
      }
      case 'attention':
        return (
          <Section key={id} title="Needs attention">
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {attention.map((item) => (
                <li key={item.id} className="flex gap-3 px-4 py-3">
                  <AlertTriangle aria-hidden="true" className={cn('mt-0.5 h-5 w-5 shrink-0', item.tone === 'bad' ? 'text-destructive' : 'text-warning')} />
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-3 sm:flex-row sm:items-center">
                    <div className="w-full min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-foreground">{item.title}</p>
                      <p className="line-clamp-3 break-words text-xs text-muted-foreground">{item.detail}</p>
                    </div>
                    <Button size="sm" variant={item.tone === 'bad' ? 'default' : 'outline'} disabled={busy === item.id} onClick={() => applyFix(item)} aria-label={`${item.fix.label}: ${item.title}`}>
                      {item.fix.label}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        );
      case 'campaigns':
        return (
          <Section key={id} title="Active campaigns" link={{ label: 'All campaigns', to: '/campaigns' }}>
            {d.progress.length === 0 ? (
              <EmptyState icon={RefreshCw} title="Nothing is sending" description="Start a campaign and its progress shows here." action={<Button variant="cta" onClick={() => navigate('/campaigns?new=1')}><Plus /> New campaign</Button>} />
            ) : (
              <ListGroup>
                {d.progress.map((c) => {
                  const total = Math.max(c.total_contacts, c.reached);
                  const done = percent(c.reached, total);
                  const sending = c.status === 'sending';
                  return (
                    <ListRow
                      key={c.id}
                      onClick={() => navigate(`/campaigns?open=${c.id}`)}
                      title={c.name}
                      subtitle={[
                        !sending && 'Paused',
                        `${c.reached.toLocaleString()} of ${total.toLocaleString()} emailed`,
                        c.replied > 0 && count(c.replied, 'reply', 'replies'),
                        c.followups_waiting > 0 && `${count(c.followups_waiting, 'follow-up')} waiting`,
                      ].filter(Boolean).join(' · ')}
                      below={<Progress value={done} muted={!sending} label={`${c.name}: ${done}% of people emailed`} />}
                      trailing={
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-10 px-0 sm:w-auto sm:px-3"
                          disabled={busy === `campaign-${c.id}`}
                          onClick={(e) => { e.stopPropagation(); toggleCampaign(c); }}
                          aria-label={`${sending ? 'Pause' : 'Resume'} ${c.name}`}
                        >
                          {sending ? <Pause /> : <Play />}
                          <span className="hidden sm:inline">{sending ? 'Pause' : 'Resume'}</span>
                        </Button>
                      }
                    />
                  );
                })}
              </ListGroup>
            )}
          </Section>
        );
      case 'senders':
        return (
          <Section key={id} title="Senders" link={{ label: 'Manage', to: '/accounts' }}>
            {d.senders.length === 0 ? (
              <EmptyState icon={AtSign} title="No mailbox connected" description="Connect Gmail or an SMTP mailbox to start sending." action={<Button onClick={() => navigate('/accounts')}>Connect a mailbox</Button>} />
            ) : (
              <ListGroup>
                {d.senders.map((s) => {
                  const used = percent(s.daily_sent, s.today_limit);
                  const blocked = s.status !== 'paused' && s.problem;
                  return (
                    <ListRow
                      key={s.id}
                      onClick={() => navigate('/accounts')}
                      title={s.email}
                      subtitle={[
                        `${s.daily_sent.toLocaleString()} of ${s.today_limit.toLocaleString()} today`,
                        s.ramp_day && `ramp day ${s.ramp_day} of ${s.ramp_days}`,
                      ].filter(Boolean).join(' · ')}
                      below={<Progress value={used} muted={s.status !== 'active'} label={`${s.email}: ${used}% of today’s limit used`} />}
                      trailing={blocked ? <StatusPill status="failed" label={s.problem === 'limit' ? 'Limited' : 'Can’t send'} /> : <StatusPill status={s.status} />}
                    />
                  );
                })}
              </ListGroup>
            )}
          </Section>
        );
      case 'chart':
        return (
          <Section key={id} title="Last 7 days">
            {d.daily.every((day) => !day.sent && !day.failed) ? (
              <EmptyState icon={Send} title="Nothing sent in the last 7 days" description="Your daily sends show here as a chart." />
            ) : (
              <div className="rounded-xl border border-border bg-card p-4">
                <WeekChart days={d.daily} kind={prefs.chart_type === 'line' ? 'line' : 'bar'} onKindChange={(kind) => setPreference('chart_type', kind).catch(showError)} />
              </div>
            )}
          </Section>
        );
      case 'latest':
        return (
          <Section key={id} title="Latest sends" link={{ label: 'See all', to: '/logs' }}>
            {d.latest.length === 0 ? (
              <EmptyState icon={Send} title="No emails yet" description="Emails from campaigns and Quick Send show here." />
            ) : (
              <ListGroup>
                {d.latest.map((s) => (
                  <ListRow
                    key={s.id}
                    title={s.recipient_email}
                    subtitle={`${timeAgo(s.at)} · ${s.error || (s.status === 'replied' ? 'Your reply' : s.campaign_name || 'Quick Send')}`}
                    trailing={<StatusPill status={s.status === 'replied' ? 'sent' : s.status} />}
                  />
                ))}
              </ListGroup>
            )}
          </Section>
        );
      case 'opens':
        return (
          <Section key={id} title="Opens and clicks">
            <StatGrid>
              <StatTile label="Opens" value={d.stats.opens.toLocaleString()} hint="an estimate" icon={Eye} />
              <StatTile label="Clicks" value={d.stats.clicks.toLocaleString()} hint="an estimate" icon={MousePointerClick} />
            </StatGrid>
          </Section>
        );
      default:
        return null;
    }
  };

  const chosen = dashboardLayout(prefs.dashboard_sections).filter((s) => s.visible).map((s) => s.id);
  const blocks: ReactNode[] = [];
  if (data) {
    const shown = chosen.filter((id) => !isHidden(id, data));
    for (let i = 0; i < shown.length; i += 1) {
      const columns = sideBySide(shown[i], shown[i + 1]);
      if (columns) {
        blocks.push(<div key={shown[i]} className={cn('grid gap-6 lg:items-start', columns)}>{render(shown[i], data)}{render(shown[i + 1], data)}</div>);
        i += 1;
      } else {
        blocks.push(render(shown[i], data));
      }
    }
  }

  const firstName = (me?.name || '').trim().split(/\s+/)[0];
  const date = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <AppShell>
      <SEO title="Dashboard" description="Today at a glance: sends, replies, campaigns and mailboxes." noindex />
      <div className="space-y-6">
        <header className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 sm:justify-start">
            <h1 className="truncate text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {greeting()}{firstName && `, ${firstName}`}
            </h1>
            <p className="shrink-0 text-sm text-muted-foreground">{date}</p>
          </div>
          <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
            <Link to="/settings/layout"><SlidersHorizontal /> Edit layout</Link>
          </Button>
        </header>

        {error && data && (
          <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-xl border border-border bg-card px-4 py-2 text-sm text-muted-foreground">
            <AlertTriangle aria-hidden="true" className="h-4 w-4 text-warning" /> Couldn’t refresh. These numbers may be out of date.
            <button type="button" onClick={load} className="py-1 font-medium text-foreground underline underline-offset-2">Try again</button>
          </p>
        )}
        {error && !data && (
          <EmptyState icon={AlertTriangle} title="Couldn’t load your dashboard" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} />
        )}
        {!data && !error && (
          <>
            <SkeletonTiles />
            <SkeletonRows rows={3} />
          </>
        )}

        {setup && <SetupChecklist setup={setup} onHide={() => setPreference('setup_hidden', true).catch(showError)} />}
        {blocks}

        {data && chosen.length === 0 && (
          <EmptyState icon={SlidersHorizontal} title="Every section is turned off" description="Choose what you want to see here." action={<Button asChild variant="outline"><Link to="/settings/layout">Edit layout</Link></Button>} />
        )}
        {data && chosen.length > 0 && (
          <Button asChild variant="ghost" className="w-full text-muted-foreground sm:hidden">
            <Link to="/settings/layout"><SlidersHorizontal /> Edit layout</Link>
          </Button>
        )}
      </div>
    </AppShell>
  );
}
