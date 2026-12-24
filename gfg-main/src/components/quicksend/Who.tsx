import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, Search, Users } from 'lucide-react';
import { api, type ContactListInfo } from '@/api';
import { BigList } from '@/components/quicksend/BigList';
import { ColumnsSheet } from '@/components/quicksend/ColumnsSheet';
import { APP_MOST, MOST, nobody, type QuickDraft, type Source } from '@/components/quicksend/draft';
import { PeopleSheet } from '@/components/quicksend/PeopleSheet';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { ListGroup } from '@/components/ui/list-row';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToastAction } from '@/components/ui/toast';
import { showError, toast } from '@/hooks/use-toast';
import type { ChangeQuick } from '@/hooks/useQuickDraft';
import type { ParsedCSV } from '@/lib/csvParser';
import { count } from '@/lib/format';
import { getPreferences, setPreference } from '@/lib/preferences';
import { asText, fromContacts, peopleIn, readPeople, type Columns, type Person } from '@/lib/quickPeople';

const SOURCES: { value: Source; label: string }[] = [{ value: 'paste', label: 'Paste' }, { value: 'file', label: 'Upload a file' }, { value: 'list', label: 'Saved list' }];
const MANY_LISTS = 6;
const remembered = () => (getPreferences().csv_mappings ?? {}) as Columns;

interface WhoProps {
  draft: QuickDraft;
  onChange: ChangeQuick;
  lists: ContactListInfo[];
  onListsChange: () => Promise<ContactListInfo[]>;
}

/** The first step: who gets it. Pasted, from a file, or a list you saved. */
export function Who({ draft, onChange, lists, onListsChange }: WhoProps) {
  const { source, text, name, people, duplicates } = draft;
  const [table, setTable] = useState<{ table: ParsedCSV; columns: Columns } | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [big, setBig] = useState<{ people: Person[]; name: string } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  const bad = people.filter((p) => !p.ok).length;
  const listName = lists.find((l) => l.list_name === name || name.startsWith(`${l.list_name}, `))?.list_name;
  const part = Math.floor((Number(/, (\d+) to \d+$/.exec(name)?.[1] ?? 1) - 1) / APP_MOST);
  const list = source === 'list' ? lists.find((l) => l.list_name === listName) : undefined;
  const shown = lists.filter((l) => l === list || l.list_name.toLowerCase().includes(find.trim().toLowerCase()));

  // A table stays only as long as its people are the ones on the list.
  useEffect(() => { if (people.length === 0 && !text) setTable(null); }, [people.length, text]);

  const take = (from: Source, content: string, called: string) => {
    const found = readPeople(content, remembered());
    if (found.people.length > MOST) {
      setBig({ people: found.people.filter((p) => p.ok), name: called.replace(/\.[^.]+$/, '') || 'Pasted list' });
      return null;
    }
    setTable(found.table ? { table: found.table, columns: found.columns! } : null);
    onChange({ source: from, name: called, text: from === 'paste' ? content : '', people: found.people, duplicates: found.duplicates });
    return found;
  };

  const upload = async (chosen: File) => {
    if (/\.(xlsx?|numbers|ods|pdf|docx?)$/i.test(chosen.name)) {
      toast({ variant: 'destructive', title: 'Save it as CSV first', description: 'In Excel or Google Sheets: File, then Download or Save as, then CSV.' });
      return;
    }
    try {
      const found = take('file', await chosen.text(), chosen.name);
      if (!found) return;
      if (found.people.length === 0) toast({ variant: 'destructive', title: 'No email addresses in that file', description: 'Choose another one, or paste the addresses.' });
      else if (found.table) setColumnsOpen(true);
    } catch (e) {
      showError(e);
    }
  };

  const loadList = async (info: ContactListInfo, at = 0) => {
    const turn = latest.current += 1;
    setLoading(info.list_name);
    try {
      const contacts = await api.getContacts(info.list_name, APP_MOST, at * APP_MOST);
      if (turn !== latest.current) return; // another one was picked meanwhile
      const end = Math.min(info.count, (at + 1) * APP_MOST);
      setTable(null);
      onChange({ ...nobody, source: 'list', name: info.count > APP_MOST ? `${info.list_name}, ${at * APP_MOST + 1} to ${end}` : info.list_name, ...fromContacts(contacts) });
    } catch (e) {
      if (turn === latest.current) showError(e);
    }
    if (turn === latest.current) setLoading(null);
  };

  const keep = (kept: Person[], said: string) => {
    const before = { people, duplicates, text };
    // What's in the box goes along, or typing in it would bring them back.
    onChange({ people: kept, ...(source === 'paste' && { text: asText(kept) }) });
    toast({ title: said, duration: 10_000, action: <ToastAction altText="Undo" onClick={() => onChange(before)}>Undo</ToastAction> });
  };

  const change = (next: Source) => {
    if (next === source) return;
    latest.current += 1;
    setLoading(null);
    const before = { source, text, name, people, duplicates };
    onChange({ ...nobody, source: next });
    if (people.length > 0) toast({ title: `${count(people.length, 'person', 'people')} taken off`, duration: 10_000, action: <ToastAction altText="Undo" onClick={() => onChange(before)}>Undo</ToastAction> });
  };

  return (
    <div className="space-y-5">
      <FilterChips label="Where the people come from" chips={SOURCES} value={source} onChange={(v) => change(v as Source)} />

      {source === 'paste' && (
        <div>
          <label htmlFor="quick-people" className="text-sm font-medium text-foreground">Email addresses</label>
          <Textarea
            id="quick-people"
            className="mt-1.5 min-h-[168px] text-base md:text-sm"
            value={text}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            onChange={(e) => { take('paste', e.target.value, ''); }}
            placeholder={'maya@example.com\nTom Reed <tom@example.com>'}
            aria-describedby="quick-people-hint"
          />
          <p id="quick-people-hint" className="mt-1.5 text-xs text-muted-foreground">One per line, or paste rows from a spreadsheet with their column names.</p>
        </div>
      )}

      {source === 'file' && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const [dropped] = e.dataTransfer.files; if (dropped) upload(dropped); }}
        >
          <input ref={file} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="Choose a file" onChange={(e) => { const [chosen] = e.target.files ?? []; e.target.value = ''; if (chosen) upload(chosen); }} />
          {people.length === 0 ? (
            <EmptyState icon={FileUp} title="A CSV or text file" description="With one person per row. Columns like name and store fill in your message." action={<Button type="button" variant="outline" onClick={() => file.current?.click()}>Choose a file</Button>} />
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => file.current?.click()}>Choose another</Button>
            </div>
          )}
        </div>
      )}

      {source === 'list' && (lists.length === 0 ? (
        <EmptyState icon={Users} title="No saved lists yet" description="Lists you import under Contacts appear here." action={<Button asChild variant="outline"><Link to="/contacts?import=1">Import contacts</Link></Button>} />
      ) : (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-foreground">Which list</legend>
          {lists.length > MANY_LISTS && (
            <div className="relative mb-2">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a list" aria-label="Find a list" className="pl-9" />
            </div>
          )}
          <ListGroup className="max-h-[22rem] overflow-y-auto">
            {shown.map((l) => (
              <Choice key={l.list_name} name="quick-list" checked={(loading ?? list?.list_name) === l.list_name} onChange={() => loadList(l)} title={l.list_name} detail={loading === l.list_name ? 'Loading…' : count(l.count, 'contact')} />
            ))}
            {shown.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No list has “{find.trim()}” in its name.</p>}
          </ListGroup>
          {list && list.count > APP_MOST && (
            <div className="mt-4">
              <label htmlFor="quick-part" className="text-sm font-medium text-foreground">Which part of it</label>
              <Select id="quick-part" className="mt-1.5" value={part} disabled={loading !== null} onChange={(e) => loadList(list, Number(e.target.value))}>
                {Array.from({ length: Math.ceil(list.count / APP_MOST) }, (_, i) => <option key={i} value={i}>People {(i * APP_MOST + 1).toLocaleString()} to {Math.min(list.count, (i + 1) * APP_MOST).toLocaleString()}</option>)}
              </Select>
            </div>
          )}
        </fieldset>
      ))}

      {people.length > 0 && !loading && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 px-4 py-3">
          <div role="status" className="min-w-[10rem] flex-1">
            <p className="text-sm font-semibold text-foreground">{count(people.length - bad, 'person', 'people')}</p>
            {(bad > 0 || duplicates > 0) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[bad > 0 && `${count(bad, 'address doesn’t', 'addresses don’t')} work`, duplicates > 0 && count(duplicates, 'duplicate')].filter(Boolean).join(' and ')} left out
              </p>
            )}
          </div>
          {table && <Button type="button" size="sm" variant="outline" onClick={() => setColumnsOpen(true)}>Columns</Button>}
          <Button type="button" size="sm" variant="outline" onClick={() => setPeopleOpen(true)}>See the list</Button>
        </div>
      )}

      {table && (
        <ColumnsSheet
          open={columnsOpen}
          onOpenChange={setColumnsOpen}
          table={table.table}
          columns={table.columns}
          onSave={(columns) => {
            setTable({ table: table.table, columns });
            onChange(peopleIn(table.table, columns));
            // For the next file with columns of these names. The newest 100 fit.
            const all = Object.entries({ ...remembered(), ...columns }).slice(-100);
            setPreference('csv_mappings', Object.fromEntries(all)).catch(() => { /* only a convenience */ });
          }}
        />
      )}
      <PeopleSheet open={peopleOpen} onOpenChange={setPeopleOpen} people={people} onKeep={keep} />
      <BigList
        people={big?.people ?? null}
        name={big?.name ?? ''}
        onClose={() => setBig(null)}
        onSaved={async (saved) => {
          const now = await onListsChange();
          setBig(null);
          const info = now.find((l) => l.list_name === saved);
          if (info) await loadList(info);
        }}
      />
    </div>
  );
}
