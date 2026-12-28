import { useCallback, useState } from 'react';
import { AlertTriangle, ListChecks, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { api, type ContactListInfo, type ContactPerson, type VerifyStatus } from '@/api';
import { PaneHeader } from '@/components/contacts/PaneHeader';
import { PersonPill } from '@/components/contacts/PersonPill';
import { PersonSheet } from '@/components/contacts/PersonSheet';
import { SearchField } from '@/components/contacts/SearchField';
import { ActionBar, ActionBarSpacer } from '@/components/ui/action-bar';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { ConfirmSheet, type ConfirmSheetProps } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { ListGroup, ListRow, MoreMenu } from '@/components/ui/list-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import { showError, toast } from '@/hooks/use-toast';
import { useLive } from '@/hooks/useLive';
import { checkedText, checkList } from '@/lib/checkList';
import { count } from '@/lib/format';
import { useKept } from '@/lib/keepPlace';

type Filter = 'all' | VerifyStatus | 'unchecked';
type Ask = Pick<ConfirmSheetProps, 'title' | 'message' | 'confirmLabel' | 'onConfirm'>;
const PAGE = 50;

const nameOf = ({ fields }: ContactPerson) => [fields.first_name || fields.name, fields.last_name].filter(Boolean).join(' ');
const detailOf = (p: ContactPerson) => [nameOf(p), p.fields.store_name || p.fields.company].filter(Boolean).join(', ');

interface ListPeopleProps {
  info: ContactListInfo;
  onAdd: () => void;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}

/** Everyone on one list: find, check and take off. */
export function ListPeople({ info, onAdd, onChanged, onDeleted }: ListPeopleProps) {
  const list = info.list_name;
  const [filter, setFilter] = useKept<Filter>(`${list}:filter`, 'all');
  const [q, setQ] = useKept(`${list}:search`, '');
  const [most, setMost] = useKept(`${list}:shown`, PAGE);
  const [person, setPerson] = useState<ContactPerson | null>(null);
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [checking, setChecking] = useState<{ done: number; of: number } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [asking, setAsking] = useState(false);

  const { data, error, reload } = useLive(useCallback(() => api.getListPeople({ list, q, status: filter === 'all' ? undefined : filter, limit: most }), [list, q, filter, most]));
  const search = useCallback((next: string) => { if (next === q) return; setQ(next); setMost(PAGE); }, [q, setQ, setMost]);
  const refresh = async () => { await Promise.all([reload(), onChanged()]); };
  const confirm = (next: Ask) => { setAsk(next); setAsking(true); };

  const check = async (what: { only?: 'unchecked'; ids?: number[] }, of: number) => {
    setChecking({ done: 0, of });
    try {
      const checked = await checkList(list, what, (done) => setChecking({ done, of }));
      await refresh();
      setPicked(null);
      toast({ title: `${count(checked.total, 'address', 'addresses')} checked`, description: checkedText(checked) });
    } catch (e) {
      showError(e);
      await refresh();
    }
    setChecking(null);
  };

  const askRemove = (who: { ids: number[] } | { status: 'invalid' }, title: string) => confirm({
    title,
    message: `They stay on your other lists. Emails already waiting to go to them still go out.`,
    confirmLabel: 'Take off the list',
    onConfirm: async () => {
      const { removed } = await api.removeContacts(list, who);
      setPicked(null);
      if ('status' in who) setFilter('all');
      await refresh();
      toast({ title: `${count(removed, 'person', 'people')} taken off` });
    },
  });

  const chips = [
    { value: 'all', label: 'All', count: info.count },
    ...([['valid', 'Valid'], ['risky', 'Risky'], ['invalid', 'Invalid'], ['unchecked', 'Not checked']] as const)
      .filter(([key]) => info[key] > 0 || filter === key).map(([value, label]) => ({ value, label, count: info[value] })),
  ];
  const people = data?.items ?? [];
  const progress = checking && (checking.of > 100 ? `Checking ${checking.done.toLocaleString()} of ${checking.of.toLocaleString()}` : 'Checking…');
  const allPicked = picked !== null && people.length > 0 && people.every((p) => picked.has(p.id));

  return (
    <section aria-label={list} className="space-y-4">
      <PaneHeader title={list} detail={count(info.count, 'person', 'people')}>
        <Button type="button" variant="outline" className="lg:hidden" onClick={onAdd}><UserPlus /> Add</Button>
        <MoreMenu
          label={`More actions for ${list}`}
          className="-mr-2 h-11 w-11"
          actions={[
            { label: 'Select people', icon: ListChecks, onSelect: () => setPicked(new Set()) },
            { label: 'Check every address', icon: ShieldCheck, onSelect: () => { if (!checking) check({}, info.count); } },
            {
              label: 'Delete list', icon: Trash2, destructive: true, onSelect: () => confirm({
                title: `Delete “${list}”?`,
                message: `This removes the list and its ${count(info.count, 'person', 'people')}. It can’t be undone. Emails already sent or waiting aren’t affected, but a draft campaign that uses this list needs another one.`,
                confirmLabel: 'Delete list',
                onConfirm: async () => { await api.deleteContactList(list); toast({ title: 'List deleted' }); onDeleted(); },
              }),
            },
          ]}
        />
      </PaneHeader>

      {info.unchecked > 0 && picked === null && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 px-4 py-3">
          <div className="min-w-[12rem] flex-1">
            <p className="text-sm font-semibold text-foreground">{count(info.unchecked, 'address', 'addresses')} not checked</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Checking finds addresses that would bounce, and campaigns leave those out.</p>
          </div>
          <Button type="button" size="sm" disabled={checking !== null} onClick={() => check({ only: 'unchecked' }, info.unchecked)}>{progress || 'Check addresses'}</Button>
        </div>
      )}
      <p role="status" className="sr-only">{progress}</p>

      <div className="space-y-3">
        <SearchField start={q} label="Find someone" onSearch={search} />
        <FilterChips label="Which people" chips={chips} value={filter} onChange={(v) => { setFilter(v as Filter); setMost(PAGE); }} />
        {filter === 'invalid' && info.invalid > 0 && !q && picked === null && (
          <Button type="button" variant="outline" onClick={() => askRemove({ status: 'invalid' }, `Take ${count(info.invalid, 'invalid address', 'invalid addresses')} off?`)}><Trash2 /> Take {info.invalid === 1 ? 'it' : `all ${info.invalid.toLocaleString()}`} off the list</Button>
        )}

        {!data && (error ? <EmptyState icon={AlertTriangle} title="Couldn’t load this list" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} /> : <SkeletonRows />)}
        {data && people.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{q ? `Nobody found for “${q}”.` : 'Nobody here.'}</p>}
        {people.length > 0 && (
          <ListGroup>
            {picked !== null && <Choice type="checkbox" checked={allPicked} onChange={() => setPicked(new Set(allPicked ? [] : people.map((p) => p.id)))} title={data!.total > people.length ? `All ${people.length.toLocaleString()} shown` : 'All of them'} />}
            {people.map((p) => (picked !== null ? (
              <Choice
                key={p.id} type="checkbox" title={p.email} detail={detailOf(p)} checked={picked.has(p.id)}
                onChange={() => setPicked((now) => { const next = new Set(now); if (!next.delete(p.id)) next.add(p.id); return next; })}
              />
            ) : <ListRow key={p.id} title={p.email} subtitle={detailOf(p)} trailing={<PersonPill person={p} />} onClick={() => setPerson(p)} />))}
          </ListGroup>
        )}
        {data && data.total > people.length && most < 1000 && <Button variant="outline" className="w-full" onClick={() => setMost(Math.min(1000, most + 100))}>Show more</Button>}
        {data && data.total > people.length && most >= 1000 && <p className="text-center text-sm text-muted-foreground">These are the first 1,000. Search to find someone else.</p>}
      </div>

      {picked !== null && (
        <>
          <ActionBarSpacer />
          <ActionBar>
            <Button type="button" variant="outline" disabled={checking !== null} onClick={() => setPicked(null)}>Cancel</Button>
            <Button type="button" variant="outline" disabled={checking !== null || picked.size === 0} onClick={() => check({ ids: [...picked] }, picked.size)}>{checking ? 'Checking…' : 'Check'}</Button>
            <Button type="button" variant="destructive" disabled={checking !== null || picked.size === 0} onClick={() => askRemove({ ids: [...picked] }, `Take ${count(picked.size, 'person', 'people')} off?`)}>Take off {picked.size > 0 && picked.size.toLocaleString()}</Button>
          </ActionBar>
        </>
      )}

      <PersonSheet
        person={person}
        onClose={() => setPerson(null)}
        onCorrect={async (p, email) => {
          setPerson(null);
          try {
            await api.correctContact(list, p.id, email);
            await check({ ids: [p.id] }, 1);
          } catch (e) {
            showError(e);
          }
        }}
        onRemove={(p) => { setPerson(null); askRemove({ ids: [p.id] }, `Take ${p.email} off?`); }}
        onBlock={(p) => {
          setPerson(null);
          confirm({
            title: `Stop emailing ${nameOf(p) || p.email}?`,
            message: `${p.email} goes on your Do not contact list. Campaigns skip them, and emails still waiting for them don’t go out.`,
            confirmLabel: 'Don’t email them',
            onConfirm: async () => { await api.addSuppressions([p.email]); await refresh(); toast({ title: 'They won’t get more emails' }); },
          });
        }}
      />
      <ConfirmSheet open={asking} onOpenChange={setAsking} title={ask?.title ?? ''} message={ask?.message} confirmLabel={ask?.confirmLabel ?? ''} onConfirm={async () => { await ask?.onConfirm(); }} />
    </section>
  );
}
