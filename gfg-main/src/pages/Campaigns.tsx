import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Plus, RefreshCw } from 'lucide-react';
import { api, type Campaign } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { listLabel, nextText, peopleText, useCampaignActions } from '@/components/campaigns/actions';
import { SenderOffNotice } from '@/components/campaigns/SenderOffNotice';
import { Button } from '@/components/ui/button';
import { DataList, type Column } from '@/components/ui/data-list';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { MoreMenu } from '@/components/ui/list-row';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { SkeletonRows } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { useLive } from '@/hooks/useLive';
import { count, percent } from '@/lib/format';
import { cn } from '@/lib/utils';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'sending', label: 'Sending' },
  { value: 'draft', label: 'Drafts' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
];

/** A draft opens where you write it, anything else on its own page. */
const pageOf = (c: Campaign) => (c.status === 'draft' ? `/campaigns/${c.id}/edit` : `/campaigns/${c.id}`);

/** Who it's for, and the parts that make it more than one email. */
function whoText(c: Campaign): string {
  const list = listLabel(c.contact_list);
  return [
    !list ? 'No contacts chosen yet' : c.status === 'draft' ? peopleText(c.people, c.contact_list) : list,
    c.follow_ups > 0 && count(c.follow_ups, 'follow-up'),
    c.versions > 1 && `${c.versions} versions`,
  ].filter(Boolean).join(', ');
}

const reachedText = (c: Campaign) => `${c.reached.toLocaleString()} of ${c.people.toLocaleString()} emailed`;

function ReachedBar({ c }: { c: Campaign }) {
  const done = percent(c.reached, c.people);
  return <Progress className="mt-2" value={done} muted={c.status !== 'sending'} label={`${c.name}: ${done}% of people emailed`} />;
}

export default function Campaigns() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data, error, reload } = useLive(api.getCampaigns);
  const { busy, main, more, sheet } = useCampaignActions(reload);

  // Old addresses.
  if (params.has('new')) return <Navigate to="/campaigns/new" replace />;
  if (params.get('open')) return <Navigate to={`/campaigns/${params.get('open')}`} replace />;

  const status = params.get('status') || 'all';
  const shown = (data || []).filter((c) => status === 'all' || c.status === status);

  const mainButton = (c: Campaign) => {
    const action = main(c);
    return (
      <Button size="sm" variant="outline" disabled={busy === c.id} onClick={(e) => { e.stopPropagation(); action.onSelect(); }} aria-label={`${action.label} ${c.name}`}>
        {action.icon && <action.icon />} {action.label}
      </Button>
    );
  };

  /** When the next email goes out, or what holds a running campaign up. */
  const nextLine = (c: Campaign, className: string) => {
    const next = c.status === 'sending' ? nextText(c) : null;
    return next && <p className={cn('text-xs', next.warn ? 'text-foreground' : 'text-muted-foreground', className)}>{next.text}</p>;
  };

  const columns: Column<Campaign>[] = [
    {
      key: 'name', header: 'Campaign', sortValue: (c) => c.name, className: 'w-full max-w-0',
      cell: (c) => (
        <>
          <Link to={pageOf(c)} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-foreground hover:underline">{c.name}</Link>
          <p className="mt-0.5 line-clamp-2 text-pretty text-xs text-muted-foreground">{whoText(c)}</p>
        </>
      ),
    },
    { key: 'status', header: 'Status', sortValue: (c) => c.status, cell: (c) => <><StatusPill status={c.status} />{nextLine(c, 'mt-1 min-w-[8.5rem] max-w-[13rem]')}</> },
    {
      key: 'reached', header: 'Emailed', sortValue: (c) => c.reached,
      cell: (c) => (c.status === 'draft' ? <span className="text-muted-foreground">Not launched</span> : (
        <div className="w-36 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {reachedText(c)}<ReachedBar c={c} />
          {c.failed > 0 && <p className="mt-1.5 text-destructive">{c.failed.toLocaleString()} failed</p>}
        </div>
      )),
    },
    { key: 'replied', header: 'Replies', align: 'right', sortValue: (c) => c.replied, cell: (c) => c.replied.toLocaleString() },
    {
      key: 'actions', header: 'Actions', srOnlyHeader: true, align: 'right',
      cell: (c) => <div className="flex items-center justify-end gap-1">{mainButton(c)}<MoreMenu actions={more(c)} label={`More actions for ${c.name}`} /></div>,
    },
  ];

  const card = (c: Campaign) => (
    <div className="relative -m-3 p-3">
      <div className="flex items-start gap-3">
        {/* The whole card opens it; the buttons sit on top. */}
        <Link to={pageOf(c)} className="line-clamp-2 !min-h-0 min-w-0 flex-1 break-words text-base font-medium leading-6 text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">{c.name}</Link>
        <StatusPill status={c.status} className="mt-0.5" />
      </div>
      <p className="line-clamp-2 text-pretty text-xs text-muted-foreground">{whoText(c)}</p>
      {c.status !== 'draft' && (
        <div className="mt-3">
          <div className="flex justify-between gap-3 text-sm tabular-nums">
            <span className="text-foreground">{reachedText(c)}</span>
            <span className="text-muted-foreground">{[c.replied > 0 && count(c.replied, 'reply', 'replies'), c.failed > 0 && `${c.failed.toLocaleString()} failed`].filter(Boolean).join(', ')}</span>
          </div>
          <ReachedBar c={c} />
        </div>
      )}
      {/* The menu stays on the left: the round + button floats on the right. */}
      <div className="relative z-10 mt-3 flex items-center gap-1">
        {mainButton(c)}
        <MoreMenu actions={more(c)} label={`More actions for ${c.name}`} />
        {nextLine(c, 'min-w-0 flex-1 pl-1')}
      </div>
    </div>
  );

  return (
    <AppShell>
      <SEO title="Campaigns" description="Your email campaigns and how they are doing." noindex />
      <div className="space-y-5">
        <PageHeader title="Campaigns" description="One email and its follow-ups, sent at your pace." />
        <SenderOffNotice />

        {error && (
          data
            ? <p role="status" className="text-sm text-muted-foreground">Couldn’t refresh, so these numbers may be out of date. <button type="button" onClick={reload} className="!min-h-0 font-medium text-foreground underline underline-offset-2">Try again</button></p>
            : <EmptyState icon={AlertTriangle} title="Couldn’t load your campaigns" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} />
        )}
        {!data && !error && <SkeletonRows />}

        {data?.length === 0 && (
          <EmptyState icon={RefreshCw} title="No campaigns yet" description="Write one email, add follow-ups for people who don’t answer, and it sends itself." action={<Button asChild variant="cta"><Link to="/campaigns/new"><Plus /> New campaign</Link></Button>} />
        )}
        {data && data.length > 0 && (
          <>
            <FilterChips
              label="Show campaigns that are"
              value={status}
              onChange={(v) => setParams(v === 'all' ? {} : { status: String(v) }, { replace: true })}
              chips={FILTERS.map((f) => ({ ...f, count: f.value === 'all' ? data.length : data.filter((c) => c.status === f.value).length }))}
            />
            <DataList
              caption="Campaigns"
              rows={shown}
              columns={columns}
              rowKey={(c) => c.id}
              renderCard={card}
              cardHasActions
              tableFrom="xl"
              onRowClick={(c) => navigate(pageOf(c))}
              empty={<EmptyState title={`No ${FILTERS.find((f) => f.value === status)?.label.toLowerCase() ?? ''} campaigns`} action={<Button variant="outline" onClick={() => setParams({}, { replace: true })}>Show all</Button>} />}
            />
          </>
        )}
      </div>
      {sheet}
    </AppShell>
  );
}
