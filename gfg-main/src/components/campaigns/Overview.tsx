import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { CampaignSummary, PersonState } from '@/api';
import { listLabel, nextText } from '@/components/campaigns/actions';
import { daysOf, emailName } from '@/components/campaigns/draft';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { StatGrid, StatTile } from '@/components/ui/stat-tile';
import { count, percent } from '@/lib/format';
import { dashboardLayout, usePreferences } from '@/lib/preferences';
import { scheduleText } from '@/lib/schedule';

const Block = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section aria-label={title}>
    <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {action}
    </div>
    <div className="divide-y divide-border rounded-xl border border-border bg-card">{children}</div>
  </section>
);

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="px-4 py-3 sm:grid sm:grid-cols-[8rem_1fr] sm:gap-4">
    <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</dt>
    <dd className="mt-0.5 min-w-0 break-words text-sm text-foreground sm:mt-0">{children}</dd>
  </div>
);

export interface OverviewProps {
  data: CampaignSummary;
  busy: boolean;
  onPeople: (state?: PersonState) => void;
  onRetryFailed: () => void;
  onSendNow: () => void;
}

/** How a launched campaign is doing: what holds it up, its numbers, each of its emails, and how it was set up. */
export function Overview({ data, busy, onPeople, onRetryFailed, onSendNow }: OverviewProps) {
  const { campaign, steps, totals, senders, failures } = data;
  const prefs = usePreferences();
  const showOpens = dashboardLayout(prefs.dashboard_sections).some((s) => s.id === 'opens' && s.visible);
  const next = campaign.status === 'sending' ? nextText(data) : null;
  const reached = steps[0]?.sent ?? 0;
  const percentOf = (part: number) => (reached > 0 ? `${percent(part, reached)}% of those emailed` : undefined);

  return (
    <div className="space-y-7">
      {next?.warn && (
        <div role="status" className="flex flex-col items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center">
          <AlertTriangle aria-hidden="true" className="hidden h-5 w-5 shrink-0 text-warning sm:block" />
          <p className="flex-1 text-sm text-foreground">{next.text}</p>
          {data.blocked
            ? <Button asChild size="sm" variant="outline"><Link to="/accounts">Open Sender Accounts</Link></Button>
            : <Button size="sm" variant="outline" disabled={busy} onClick={onSendNow}>Send now</Button>}
        </div>
      )}

      <StatGrid>
        <StatTile label="Emailed" value={reached.toLocaleString()} hint={`of ${count(totals.people, 'person', 'people')}${totals.unsubscribed ? `, ${totals.unsubscribed.toLocaleString()} unsubscribed` : ''}`} onClick={() => onPeople()} />
        <StatTile label="Replies" value={totals.replied.toLocaleString()} hint={percentOf(totals.replied)} tone={totals.replied ? 'good' : 'default'} onClick={() => onPeople('replied')} />
        <StatTile label="Waiting" value={totals.waiting.toLocaleString()} hint={totals.waiting ? (campaign.status === 'paused' ? 'until you resume' : 'emails in line') : undefined} onClick={() => onPeople('waiting')} />
        <StatTile label="Failed" value={totals.failed.toLocaleString()} tone={totals.failed ? 'bad' : 'default'} onClick={() => onPeople('failed')} />
        {showOpens && <StatTile label="Emails opened" value={totals.opened.toLocaleString()} hint="an estimate" />}
        {showOpens && <StatTile label="Emails clicked" value={totals.clicked.toLocaleString()} hint="an estimate" />}
      </StatGrid>

      <Block title={steps.length > 1 ? 'Each email' : 'The email'}>
        {steps.map((s) => {
          const done = percent(s.sent, totals.people);
          const details = [
            s.replied > 0 && count(s.replied, 'reply', 'replies'),
            s.waiting > 0 && `${s.waiting.toLocaleString()} waiting`,
            s.failed > 0 && `${s.failed.toLocaleString()} failed`,
            showOpens && s.opened > 0 && `${s.opened.toLocaleString()} opened`,
            showOpens && s.clicked > 0 && `${s.clicked.toLocaleString()} clicked`,
          ].filter(Boolean).join(', ');
          return (
            <div key={s.step_number} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-sm font-medium text-foreground">{emailName(s.step_number)}</p>
                <p className="shrink-0 text-sm tabular-nums text-foreground">{s.sent.toLocaleString()} sent</p>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {s.subject || (s.step_number > 1 ? 'In the same conversation' : 'No subject')}
                {s.step_number > 1 && s.delay_seconds != null && `, ${count(daysOf(s.delay_seconds), 'day')} later`}
              </p>
              <Progress className="mt-2" value={done} muted={campaign.status !== 'sending'} label={`${emailName(s.step_number)}: ${done}% of people`} />
              {details && <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">{details}</p>}
            </div>
          );
        })}
      </Block>

      {failures.length > 0 && (
        <Block title="Why emails failed" action={<Button size="sm" variant="outline" disabled={busy} onClick={onRetryFailed}><RotateCcw /> Retry failed</Button>}>
          {failures.map((f) => (
            <div key={f.reason} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
              <p className="min-w-0 break-words text-foreground">{f.reason}</p>
              <p className="shrink-0 tabular-nums text-muted-foreground">{count(f.people, 'email')}</p>
            </div>
          ))}
        </Block>
      )}

      <Block title="How it’s set up" action={campaign.status === 'paused' ? <Button asChild size="sm" variant="outline"><Link to={`/campaigns/${campaign.id}/edit`}>Edit</Link></Button> : undefined}>
        <dl className="divide-y divide-border">
          <Fact label="Contacts">{listLabel(campaign.contact_list) || 'No list'}{campaign.send_order === 'random' && ', in random order'}</Fact>
          <Fact label="When">{scheduleText(campaign)}</Fact>
          <Fact label="From">
            {senders.length === 0 ? 'No mailbox. Connect one to keep sending.' : (
              <ul className="space-y-1">
                {senders.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-x-4">
                    <span className="min-w-0 break-all">{s.email}</span>
                    <span className="tabular-nums text-muted-foreground">{s.status === 'active' ? `${s.daily_sent.toLocaleString()} of ${s.today_limit.toLocaleString()} today` : 'Paused'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Fact>
          {campaign.versions > 1 && <Fact label="First email">{campaign.versions} versions that take turns</Fact>}
        </dl>
      </Block>
    </div>
  );
}
