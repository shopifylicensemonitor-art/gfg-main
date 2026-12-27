import { useCallback, useId, useState } from 'react';
import { AlertTriangle, Ban } from 'lucide-react';
import { api, type Suppression } from '@/api';
import { PaneHeader } from '@/components/contacts/PaneHeader';
import { SearchField } from '@/components/contacts/SearchField';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { useLive } from '@/hooks/useLive';
import { count, errorText } from '@/lib/format';
import { readPeople } from '@/lib/quickPeople';
import { timeAgo } from '@/lib/time';
import { useKept } from '@/lib/keepPlace';

const PAGE = 50;
const byYou = (s: Suppression) => s.source === 'manual';

/** People no campaign emails: those who unsubscribed, and those you add. */
export function DoNotContact({ onChanged }: { onChanged: () => Promise<void> }) {
  const id = useId();
  const [q, setQ] = useKept('blocked-search', '');
  const [most, setMost] = useKept('blocked-shown', PAGE);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [allow, setAllow] = useState<Suppression | null>(null);
  const [asking, setAsking] = useState(false);
  const { data, error, reload } = useLive(useCallback(() => api.getSuppressions(q, most), [q, most]));
  const search = useCallback((next: string) => { if (next === q) return; setQ(next); setMost(PAGE); }, [q, setQ, setMost]);
  const refresh = async () => { await Promise.all([reload(), onChanged()]); };
  const emails = readPeople(text).people.filter((p) => p.ok).map((p) => p.email);

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { added } = await api.addSuppressions(emails);
      await refresh();
      setAdding(false);
      toast({ title: added > 0 ? `${count(added, 'person', 'people')} added` : 'They were already on it' });
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(false);
  };
  const openAdd = () => { setText(''); setProblem(null); setAdding(true); };

  return (
    <section aria-label="Do not contact" className="space-y-4">
      <PaneHeader title="Do not contact" detail="Campaigns skip these people. Anyone who unsubscribes is added by itself.">
        <Button type="button" variant="outline" onClick={openAdd}>Add</Button>
      </PaneHeader>

      {!data && (error ? <EmptyState icon={AlertTriangle} title="Couldn’t load the list" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} /> : <SkeletonRows />)}
      {data && data.total === 0 && !q && <EmptyState icon={Ban} title="Nobody here" description="Add addresses that should never get a campaign, such as your own customers." />}
      {(q || (data && data.total > 0)) && (
        <div className="space-y-3">
          <SearchField start={q} label="Find an address" onSearch={search} />
          {data && data.items.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Nobody found for “{q}”.</p>}
          {data && data.items.length > 0 && (
            <ListGroup>
              {data.items.map((s) => (
                <ListRow
                  key={s.email}
                  title={s.email}
                  subtitle={`${byYou(s) ? 'Added by you' : 'Unsubscribed'}${s.created_at ? `, ${timeAgo(s.created_at)}` : ''}`}
                  actions={[{ label: 'Allow emails again', onSelect: () => { setAllow(s); setAsking(true); } }]}
                />
              ))}
            </ListGroup>
          )}
          {data && data.total > data.items.length && (most < 1000
            ? <Button variant="outline" className="w-full" onClick={() => setMost(Math.min(1000, most + 100))}>Show more</Button>
            : <p className="text-center text-sm text-muted-foreground">These are the newest 1,000. Search to find someone else.</p>)}
        </div>
      )}

      <Sheet
        open={adding}
        onOpenChange={(o) => { if (!busy) setAdding(o); }}
        title="Don’t contact these people"
        description="Emails still waiting for them don’t go out."
        desktop="center"
        footer={<Button disabled={busy || emails.length === 0} onClick={add}>{busy ? 'Adding…' : emails.length > 0 ? `Add ${count(emails.length, 'person', 'people')}` : 'Add people'}</Button>}
      >
        <label htmlFor={id} className="text-sm font-medium text-foreground">Email addresses</label>
        <Textarea id={id} rows={5} className="mt-1.5 text-base md:text-sm" value={text} disabled={busy} spellCheck={false} autoCapitalize="none" autoCorrect="off" onChange={(e) => setText(e.target.value)} />
        {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
      </Sheet>
      <ConfirmSheet
        open={asking}
        onOpenChange={setAsking}
        title={`Allow emails to ${allow?.email ?? ''}?`}
        message={allow && !byYou(allow) ? 'They asked not to get your emails. Only allow it if they’ve told you they want them again.' : 'Campaigns can email them again.'}
        confirmLabel="Allow emails again"
        destructive={Boolean(allow && !byYou(allow))}
        onConfirm={async () => { if (allow) await api.removeSuppression(allow.email); await refresh(); toast({ title: 'Emails allowed again' }); }}
      />
    </section>
  );
}
