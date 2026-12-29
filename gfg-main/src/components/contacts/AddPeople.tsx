import { useEffect, useId, useRef, useState } from 'react';
import { api, type ContactListInfo } from '@/api';
import { ColumnsSheet } from '@/components/quicksend/ColumnsSheet';
import { Button } from '@/components/ui/button';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { count, errorText } from '@/lib/format';
import { fileText, rememberColumns, rememberedColumns } from '@/lib/importFile';
import { isAddress, peopleIn, readPeople, type PeopleFound } from '@/lib/quickPeople';

type How = 'file' | 'paste' | 'one';
const HOW = [{ value: 'file', label: 'Upload a file' }, { value: 'paste', label: 'Paste' }, { value: 'one', label: 'One person' }];
const NEW = '\u0000new';
const AT_ONCE = 1000;
const nobody: PeopleFound = { people: [], duplicates: 0 };

interface AddPeopleProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: ContactListInfo[];
  /** The list that is open, chosen from the start. */
  list: string | null;
  onAdded: (list: string) => void;
}

/** Puts people on a list: from a file, pasted, or one by hand. */
export function AddPeople({ open, onOpenChange, lists, list, onAdded }: AddPeopleProps) {
  const id = useId();
  const [how, setHow] = useState<How>('file');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [found, setFound] = useState<PeopleFound>(nobody);
  const [one, setOne] = useState({ email: '', name: '' });
  const [to, setTo] = useState(NEW);
  const [name, setName] = useState('');
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const start = useRef(NEW);
  start.current = list ?? NEW;
  useEffect(() => {
    if (!open) return;
    setHow('file'); setText(''); setFileName(''); setFound(nobody); setOne({ email: '', name: '' }); setTo(start.current); setName(''); setError(null);
  }, [open]);

  const good = how === 'one'
    ? (isAddress(one.email.trim()) ? [{ email: one.email.trim(), fields: one.name.trim() ? { first_name: one.name.trim() } : {} }] : [])
    : found.people.filter((p) => p.ok);
  const bad = found.people.length - found.people.filter((p) => p.ok).length;
  const unknown = found.unknown?.length ?? 0;
  const target = (to === NEW ? name : to).trim();
  const busy = done !== null;

  const change = (next: How) => { setHow(next); setError(null); setFileName(''); setText(''); setFound(nobody); };
  const upload = async (chosen: File) => {
    setError(null);
    try {
      const people = readPeople(await fileText(chosen), rememberedColumns());
      if (people.people.length === 0) throw new Error('There are no email addresses in that file. Choose another one, or paste the addresses.');
      setFileName(chosen.name);
      setFound(people);
      if (people.unknown?.length) setColumnsOpen(true);
      if (!name) setName(chosen.name.replace(/\.[^.]+$/, '').slice(0, 120));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const add = async () => {
    setError(null);
    setDone(0);
    try {
      let added = 0;
      for (let i = 0; i < good.length; i += AT_ONCE) {
        added += (await api.importBulkContacts(target, good.slice(i, i + AT_ONCE).map(({ email, fields }) => ({ email, fields })))).added;
        setDone(Math.min(good.length, i + AT_ONCE));
      }
      const rest = good.length - added;
      if (added === 0) throw new Error(good.length === 1 ? 'That address is already on this list.' : 'All of them are already on this list.');
      toast({ title: `${count(added, 'person', 'people')} added`, description: rest > 0 ? `${rest.toLocaleString()} left out: already on the list, or not a working address.` : undefined });
      onOpenChange(false);
      onAdded(target);
    } catch (e) {
      setError(errorText(e));
    }
    setDone(null);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => { if (!busy) onOpenChange(o); }}
      title="Add people"
      footer={
        <Button disabled={busy || good.length === 0 || !target} onClick={add}>
          {busy ? (good.length > AT_ONCE ? `Adding ${done!.toLocaleString()} of ${good.length.toLocaleString()}` : 'Adding…') : good.length > 0 ? `Add ${count(good.length, 'person', 'people')}` : 'Add people'}
        </Button>
      }
    >
      <div className="space-y-5">
        <FilterChips label="How to add them" chips={HOW} value={how} onChange={(v) => change(v as How)} />

        {how === 'file' && (
          <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const [dropped] = e.dataTransfer.files; if (dropped) upload(dropped); }}>
            <input ref={file} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="Choose a file" onChange={(e) => { const [chosen] = e.target.files ?? []; e.target.value = ''; if (chosen) upload(chosen); }} />
            {fileName && <p className="mb-2 break-words text-sm font-medium text-foreground">{fileName}</p>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => file.current?.click()}>{fileName ? 'Choose another file' : 'Choose a file'}</Button>
            {!fileName && <p className="mt-2 text-sm text-muted-foreground">A CSV or text file with one person per row. Its other columns, such as name and store, fill in your emails.</p>}
          </div>
        )}

        {how === 'paste' && (
          <div>
            <label htmlFor={`${id}-text`} className="text-sm font-medium text-foreground">Email addresses</label>
            <Textarea
              id={`${id}-text`} rows={6} className="mt-1.5 text-base md:text-sm" value={text} disabled={busy} spellCheck={false} autoCapitalize="none" autoCorrect="off"
              placeholder={'maya@example.com\nTom Reed <tom@example.com>'} aria-describedby={`${id}-hint`}
              onChange={(e) => { setText(e.target.value); setFound(readPeople(e.target.value, rememberedColumns())); }}
            />
            <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground">One per line, or paste rows from a spreadsheet with their column names.</p>
          </div>
        )}

        {how === 'one' && (
          <div className="space-y-4">
            <div>
              <label htmlFor={`${id}-email`} className="text-sm font-medium text-foreground">Email address</label>
              <Input id={`${id}-email`} type="email" inputMode="email" autoComplete="off" className="mt-1.5" value={one.email} disabled={busy} onChange={(e) => setOne({ ...one, email: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`${id}-name`} className="text-sm font-medium text-foreground">First name (optional)</label>
              <Input id={`${id}-name`} autoComplete="off" className="mt-1.5" value={one.name} disabled={busy} onChange={(e) => setOne({ ...one, name: e.target.value })} />
            </div>
          </div>
        )}

        {how !== 'one' && found.people.length > 0 && (
          <div className="flex items-center gap-3 rounded-xl bg-muted/50 px-4 py-3">
            <div role="status" className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">{count(good.length, 'person', 'people')} found</p>
              {unknown > 0 && <p className="mt-0.5 text-xs text-foreground">{count(unknown, 'column')} we don’t know. All are kept; say what they are.</p>}
              {(bad > 0 || found.duplicates > 0) && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Left out: {[bad > 0 && count(bad, 'broken address', 'broken addresses'), found.duplicates > 0 && count(found.duplicates, 'duplicate')].filter(Boolean).join(' and ')}
                </p>
              )}
            </div>
            {found.table && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setColumnsOpen(true)}>Columns</Button>}
          </div>
        )}

        <div className="space-y-4">
          {lists.length > 0 && (
            <div>
              <label htmlFor={`${id}-to`} className="text-sm font-medium text-foreground">Which list</label>
              <Select id={`${id}-to`} className="mt-1.5" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)}>
                {lists.map((l) => <option key={l.list_name} value={l.list_name}>{l.list_name}</option>)}
                <option value={NEW}>A new list</option>
              </Select>
            </div>
          )}
          {to === NEW && (
            <div>
              <label htmlFor={`${id}-list`} className="text-sm font-medium text-foreground">Name of the new list</label>
              <Input id={`${id}-list`} autoComplete="off" className="mt-1.5" maxLength={120} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      {found.table && found.columns && (
        <ColumnsSheet
          open={columnsOpen}
          onOpenChange={setColumnsOpen}
          table={found.table}
          columns={found.columns}
          unknown={found.unknown}
          onSave={(columns) => { setFound({ table: found.table, columns, ...peopleIn(found.table!, columns) }); rememberColumns(columns); }}
        />
      )}
    </Sheet>
  );
}
