import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Search, Users } from 'lucide-react';
import { api, type CampaignPerson, type CampaignPersonDetail, type PersonState } from '@/api';
import { emailName } from '@/components/campaigns/draft';
import { EmailBody } from '@/components/campaigns/EmailPreview';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonRows } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { useAction } from '@/hooks/useAction';
import { useLive } from '@/hooks/useLive';
import { errorText } from '@/lib/format';
import { timeAgo, whenText } from '@/lib/time';
import { cn } from '@/lib/utils';

const PAGE = 50;
const STATES: { value: PersonState | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'sent', label: 'Sent' },
  { value: 'replied', label: 'Replied' },
  { value: 'failed', label: 'Failed' },
  { value: 'unsubscribed', label: 'Unsubscribed' },
];
const pill = (state: PersonState) => (state === 'waiting' ? 'pending' : state);

/** What happened last with someone, or what comes next. */
function stateText(p: CampaignPerson): string {
  const email = emailName(p.step);
  if (p.state === 'waiting') return Date.parse(p.at || '') > Date.now() ? `${email} ${whenText(p.at)}` : `${email} is next in line`;
  if (p.state === 'failed') return `${email} failed${p.error ? `: ${p.error}` : ''}`;
  if (p.state === 'replied') return p.at ? `Replied after the ${email.toLowerCase()}` : 'Replied';
  if (p.state === 'unsubscribed') return 'Gets no more emails from you';
  return `${email} sent ${timeAgo(p.at)}`;
}

type SentEmail = CampaignPersonDetail['emails'][number];
const EMAIL_STATE = { sent: 'Sent', failed: 'Failed', pending: 'Waiting' };

function SentEmailRow({ email, open, onToggle }: { email: SentEmail; open: boolean; onToggle: () => void }) {
  const when = email.status === 'sent' ? `Sent ${timeAgo(email.at)}${email.sender ? ` from ${email.sender}` : ''}`
    : email.status === 'failed' ? email.error || 'It couldn’t be sent'
    : Date.parse(email.at || '') > Date.now() ? `Goes out ${whenText(email.at)}` : 'Next in line';
  const heading = (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-foreground">{emailName(email.step)}</span>
      <span className="block break-words text-xs text-muted-foreground">{when}</span>
      {email.status === 'sent' && (email.opened || email.clicked) && <span className="block text-xs text-muted-foreground">{email.clicked ? 'Opened and clicked' : 'Opened'} (an estimate)</span>}
    </span>
  );
  if (!email.body_html) {
    return <div className="flex items-start gap-3 px-4 py-3">{heading}<StatusPill status={email.status} label={EMAIL_STATE[email.status]} /></div>;
  }
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {heading}
        <ChevronDown aria-hidden="true" className={cn('mt-0.5 h-5 w-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="border-t border-border">
          <p className="px-4 py-2 text-sm font-medium text-foreground">{email.subject}</p>
          <EmailBody fonts html={email.body_html} title={emailName(email.step)} />
        </div>
      )}
    </div>
  );
}

function PersonSheet({ campaignId, email, onClose, onChanged }: { campaignId: number; email: string | null; onClose: () => void; onChanged: () => Promise<void> }) {
  const [person, setPerson] = useState<CampaignPersonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    if (!email) return;
    try {
      setPerson(await api.getCampaignPerson(campaignId, email));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [campaignId, email]);
  useEffect(() => { setPerson(null); setOpen(null); load(); }, [load]);

  const { busy, run } = useAction(async () => { await Promise.all([load(), onChanged()]); });
  const mark = (status: 'replied' | 'unsubscribed') => run(status, async () => {
    await api.updateCampaignRecipientStatus(campaignId, email!, status);
    return status === 'replied' ? 'Marked as replied' : 'Unsubscribed';
  });

  const done = person?.state === 'unsubscribed';
  return (
    <>
      <Sheet
        open={email !== null}
        onOpenChange={(o) => { if (!o) onClose(); }}
        title={person?.name || email || ''}
        description={person?.name ? person.email : undefined}
        footer={person && !done && (
          <>
            <Button variant="outline" disabled={busy !== null} onClick={() => setAsking(true)}>Unsubscribe</Button>
            {person.state !== 'replied' && <Button variant="outline" disabled={busy !== null} onClick={() => mark('replied')}>Mark as replied</Button>}
          </>
        )}
      >
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!person && !error && <SkeletonRows rows={2} />}
        {person && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <StatusPill status={pill(person.state)} />
              <p className="min-w-0 break-words text-sm text-muted-foreground">{stateText(person)}</p>
            </div>
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {person.emails.map((e) => <SentEmailRow key={e.id} email={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />)}
              {person.emails.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No emails left in this campaign.</p>}
            </div>
            {!done && person.state !== 'replied' && <p className="text-xs text-muted-foreground">Someone who replied gets no more emails from this campaign.</p>}
          </div>
        )}
      </Sheet>
      <ConfirmSheet
        open={asking}
        onOpenChange={setAsking}
        title={`Unsubscribe ${email}?`}
        message="They get no more emails from this campaign or any later one."
        confirmLabel="Unsubscribe"
        onConfirm={() => mark('unsubscribed')}
      />
    </>
  );
}

/** Everyone in a campaign: search, filter by what happened, open one to see their emails. */
export function People({ campaignId, state, onState }: { campaignId: number; state: string; onState: (state: string) => void }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [person, setPerson] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => setOffset(0), [q, state]);

  const get = useCallback(() => api.getCampaignPeople(campaignId, { q, status: state === 'all' ? '' : state, limit: PAGE, offset }), [campaignId, q, state, offset]);
  const { data, error, reload } = useLive(get);

  if (error && !data) return <EmptyState title="Couldn’t load the people in this campaign" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} />;
  if (!data) return <SkeletonRows />;
  if (data.counts.all === 0) return <EmptyState icon={Users} title="Nobody yet" description="The people show here once the campaign is launched." />;

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search by name, address or store" aria-label="Search the people in this campaign" className="pl-9" />
      </div>
      <FilterChips
        label="Show people who are"
        value={state}
        onChange={(v) => onState(String(v))}
        chips={STATES.filter((s) => s.value === 'all' || s.value === state || data.counts[s.value] > 0).map((s) => ({ ...s, count: data.counts[s.value] }))}
      />
      {data.rows.length === 0 ? (
        <EmptyState icon={Search} title="Nobody matches" description={q ? `No address or detail contains “${q}”.` : undefined} action={<Button variant="outline" onClick={() => { setTyped(''); onState('all'); }}>Show everyone</Button>} />
      ) : (
        <ListGroup>
          {data.rows.map((p) => (
            <ListRow
              key={p.email}
              onClick={() => setPerson(p.email)}
              title={p.name || p.email}
              subtitle={(
                <span className="whitespace-normal break-words">
                  {p.name && <span className="block">{p.email}</span>}
                  {stateText(p)}
                </span>
              )}
              trailing={<StatusPill status={pill(p.state)} />}
            />
          ))}
        </ListGroup>
      )}
      {data.total > PAGE && (
        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <p className="text-sm tabular-nums text-muted-foreground">{(offset + 1).toLocaleString()}–{Math.min(offset + PAGE, data.total).toLocaleString()} of {data.total.toLocaleString()}</p>
          <Button variant="outline" size="sm" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>
      )}
      <PersonSheet campaignId={campaignId} email={person} onClose={() => setPerson(null)} onChanged={reload} />
    </div>
  );
}
