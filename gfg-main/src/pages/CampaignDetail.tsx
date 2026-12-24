import { useCallback } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, Pencil } from 'lucide-react';
import { api } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { nextText, sendWaiting, useCampaignActions } from '@/components/campaigns/actions';
import { Activity } from '@/components/campaigns/Activity';
import { Emails } from '@/components/campaigns/Emails';
import { Overview } from '@/components/campaigns/Overview';
import { People } from '@/components/campaigns/People';
import { SenderOffNotice } from '@/components/campaigns/SenderOffNotice';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { MoreMenu } from '@/components/ui/list-row';
import { Skeleton, SkeletonTiles } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLive } from '@/hooks/useLive';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'recipients', label: 'Recipients' },
  { id: 'emails', label: 'Emails' },
  { id: 'activity', label: 'Activity' },
];

function Detail({ id }: { id: number }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const get = useCallback(() => api.getCampaignSummary(id), [id]);
  const { data, error, reload } = useLive(get);
  const { busy, run, main, more, retryFailed, sheet } = useCampaignActions(reload, () => navigate('/campaigns', { replace: true }));

  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab')! : 'overview';
  const show = (next: string, status = 'all') => setParams({
    ...(next !== 'overview' && { tab: next }),
    ...(next === 'recipients' && status !== 'all' && { status }),
  }, { replace: true });

  if (!data) {
    return error
      ? <EmptyState icon={AlertTriangle} title="Couldn’t open this campaign" description={error} action={<Button asChild variant="outline"><Link to="/campaigns">See all campaigns</Link></Button>} />
      : <div className="space-y-6"><Skeleton className="h-16 w-2/3" /><SkeletonTiles /></div>;
  }

  const { campaign, totals } = data;
  const short = { id, name: campaign.name, status: campaign.status, waiting: totals.waiting, failed: totals.failed };
  const action = main(short);
  const draft = campaign.status === 'draft';
  const next = campaign.status === 'sending' ? nextText(data) : null;

  return (
    <>
      <SEO title={campaign.name} description="How this campaign is doing." noindex />
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="line-clamp-2 break-words text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{campaign.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusPill status={campaign.status} />
            {next && !next.warn && <p className="text-sm text-muted-foreground">{next.text}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={campaign.status === 'sending' ? 'outline' : 'cta'} disabled={busy !== null} onClick={action.onSelect}>
            {action.icon && <action.icon />} {action.label}
          </Button>
          <MoreMenu actions={more(short)} label="More actions for this campaign" className="border border-border" />
        </div>
      </header>
      {campaign.status === 'sending' && <div className="mt-4 empty:hidden"><SenderOffNotice /></div>}
      {error && <p role="status" className="mt-3 text-sm text-muted-foreground">Couldn’t refresh, so these numbers may be out of date.</p>}

      <Tabs value={tab} onValueChange={(t) => show(t)} className="mt-4">
        <TabsList aria-label="About this campaign">
          {TABS.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="overview">
          {draft ? (
            <EmptyState icon={Pencil} title="This campaign hasn’t been launched" description="Its numbers show here once emails go out." action={<Button asChild><Link to={`/campaigns/${id}/edit`}>Continue writing</Link></Button>} />
          ) : (
            <Overview data={data} busy={busy !== null} onPeople={(state) => show('recipients', state)} onRetryFailed={() => retryFailed(short)} onSendNow={() => run(id, () => sendWaiting(id))} />
          )}
        </TabsContent>
        <TabsContent value="recipients"><People campaignId={id} state={params.get('status') || 'all'} onState={(state) => show('recipients', state)} /></TabsContent>
        <TabsContent value="emails"><Emails campaignId={id} steps={data.steps.map((s) => s.step_number)} /></TabsContent>
        <TabsContent value="activity"><Activity campaignId={id} /></TabsContent>
      </Tabs>
      {sheet}
    </>
  );
}

/** One campaign: how it's doing, who is in it, its emails, and what happened. */
export default function CampaignDetail() {
  const { id } = useParams();
  return (
    <AppShell>
      <Link to="/campaigns" className="-ml-1 inline-flex items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Campaigns
      </Link>
      {/* Another campaign starts afresh. */}
      <Detail key={id} id={Number(id)} />
    </AppShell>
  );
}
