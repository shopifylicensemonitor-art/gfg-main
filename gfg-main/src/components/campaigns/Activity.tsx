import { useCallback, useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { api, type CampaignEvent } from '@/api';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { errorText } from '@/lib/format';
import { timeAgo, whenText } from '@/lib/time';

const PAGE = 50;

function eventText(e: CampaignEvent): string {
  const when = timeAgo(e.at);
  const reason = (e.reason || 'no reason given').replace(/\.$/, '');
  if (e.status === 'retry') return `${when}, didn’t go out: ${reason}${e.retry_at && Date.parse(e.retry_at) > Date.now() ? `. Next try ${whenText(e.retry_at)}` : ''}`;
  if (e.status === 'failed') return `${when}: ${reason}`;
  return `${when}${e.sender ? `, from ${e.sender}` : ''}`;
}

/** What happened in a campaign, newest first. */
export function Activity({ campaignId }: { campaignId: number }) {
  const [events, setEvents] = useState<CampaignEvent[] | null>(null);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (before = 0) => {
    try {
      const page = await api.getCampaignActivity(campaignId, before, PAGE);
      setEvents((had) => (before ? [...(had || []), ...page] : page));
      setOlder(page.length === PAGE);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [campaignId]);
  useEffect(() => { load(); }, [load]);

  if (error && !events) return <EmptyState title="Couldn’t load what happened" description={error} action={<Button variant="outline" onClick={() => load()}>Try again</Button>} />;
  if (!events) return <SkeletonRows />;
  if (events.length === 0) return <EmptyState icon={ScrollText} title="Nothing has happened yet" description="Every email that goes out or fails shows here." />;

  return (
    <div className="space-y-4">
      <ListGroup>
        {events.map((e) => (
          <ListRow
            key={e.id}
            title={e.email || 'This campaign'}
            subtitle={<span className="whitespace-normal break-words">{eventText(e)}</span>}
            trailing={e.status === 'retry' ? <StatusPill status="risky" label="Trying again" /> : <StatusPill status={e.status} />}
          />
        ))}
      </ListGroup>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {older && <Button variant="outline" className="w-full sm:w-auto" onClick={() => load(events[events.length - 1].id)}>Show older</Button>}
    </div>
  );
}
