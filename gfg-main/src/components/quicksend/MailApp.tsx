import { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { QuickDraft } from '@/components/quicksend/draft';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow, type RowAction } from '@/components/ui/list-row';
import type { ChangeQuick } from '@/hooks/useQuickDraft';
import { count } from '@/lib/format';
import { websiteOf, type Person } from '@/lib/quickPeople';
import { cn } from '@/lib/utils';

const PAGE = 25;
const SIZE_MOST = 100;

/** How "Open in my email app" writes its emails: one each or in groups, and who else gets a copy. */
export function MailSettings({ draft, onChange }: { draft: QuickDraft; onChange: ChangeQuick }) {
  const id = useId();
  const { mail } = draft;
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(String(mail.size));
  const set = (next: Partial<QuickDraft['mail']>) => onChange((d) => ({ mail: { ...d.mail, ...next } }));
  const more = [mail.brand && 'your name', mail.cc && 'CC', mail.bcc && 'BCC', mail.myInbox && 'your inbox'].filter(Boolean).join(', ');

  const line = (key: 'brand' | 'cc' | 'bcc' | 'myInbox', label: string, hint: string, placeholder: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="text-sm font-medium text-foreground">{label}</label>
      <Input
        id={`${id}-${key}`}
        className="mt-1.5"
        value={mail[key]}
        onChange={(e) => set({ [key]: e.target.value })}
        placeholder={placeholder}
        autoComplete="off"
        {...(key !== 'brand' && { inputMode: 'email' as const, autoCapitalize: 'none', spellCheck: false })}
        aria-describedby={`${id}-${key}-hint`}
      />
      <p id={`${id}-${key}-hint`} className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  return (
    <>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-foreground">Write</legend>
        <ListGroup>
          <Choice name={`${id}-grouped`} checked={!mail.grouped} onChange={() => set({ grouped: false })} title="One email for each person" detail="With their own name and details" />
          <Choice name={`${id}-grouped`} checked={mail.grouped} onChange={() => set({ grouped: true })} title="One email for a group" detail="In BCC, so they don’t see each other. Everyone reads the same text." />
          {mail.grouped && (
            <div className="flex items-center gap-3 px-4 py-3">
              <label htmlFor={`${id}-size`} className="flex-1 text-sm text-foreground">People in a group</label>
              <Input
                id={`${id}-size`} type="number" inputMode="numeric" min={2} max={SIZE_MOST} className="w-20" value={size}
                onChange={(e) => { setSize(e.target.value); const n = parseInt(e.target.value, 10); if (n >= 2 && n <= SIZE_MOST) set({ size: n }); }}
                onBlur={() => setSize(String(mail.size))}
              />
            </div>
          )}
        </ListGroup>
      </fieldset>

      <div className="rounded-xl border border-border bg-card">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">Copies and your name</span>
            {!open && <span className="block truncate text-xs text-muted-foreground">{more ? `Set: ${more}` : 'CC, BCC, your own inbox'}</span>}
          </span>
          <ChevronDown aria-hidden="true" className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
        {open && (
          <div className="space-y-4 border-t border-border px-4 py-4">
            {line('brand', 'Your name or brand', 'Fills in {{brand}}.', 'Brightlane')}
            {line('cc', 'CC', 'Gets a copy of every email.', 'partner@example.com')}
            {mail.cc.trim() && (
              <Choice type="checkbox" className="-mx-1 !min-h-11 px-1 py-2 sm:px-1" checked={mail.hideCc} onChange={(e) => set({ hideCc: e.target.checked })} title="Hide them from readers" detail="Puts them in BCC instead" />
            )}
            {line('bcc', 'BCC', 'Gets a hidden copy of every email.', 'archive@example.com')}
            {line('myInbox', 'Address it to yourself', 'Your address goes in To, and the people in BCC.', 'you@example.com')}
          </div>
        )}
      </div>
    </>
  );
}

interface OpenListProps {
  people: Person[];
  isOpened: (email: string) => boolean;
  onOpen: (person: Person) => void;
  onUnmark: (people: Person[]) => void;
  /** The goal for today is reached. */
  stopped: boolean;
}

/** Everyone who gets it, with what you've opened so far. */
export function OpenList({ people, isOpened, onOpen, onUnmark, stopped }: OpenListProps) {
  const [filter, setFilter] = useState('all');
  const [most, setMost] = useState(PAGE);
  useEffect(() => { setMost(PAGE); }, [filter]);
  const opened = people.filter((p) => isOpened(p.email));
  const shown = filter === 'all' ? people : filter === 'opened' ? opened : people.filter((p) => !isOpened(p.email));

  return (
    <section aria-label="People">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 role="status" className="text-sm font-semibold text-foreground">{opened.length.toLocaleString()} of {count(people.length, 'person', 'people')} opened</h3>
        {opened.length > 0 && <Button type="button" size="sm" variant="ghost" className="-mr-3" onClick={() => onUnmark(opened)}>Start again</Button>}
      </div>
      {opened.length > 0 && (
        <FilterChips
          className="mb-2"
          label="Which people"
          value={filter}
          onChange={(v) => setFilter(v as string)}
          chips={[{ value: 'all', label: 'All' }, { value: 'waiting', label: 'Not yet', count: people.length - opened.length }, { value: 'opened', label: 'Opened', count: opened.length }]}
        />
      )}
      {shown.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Nobody here.</p> : (
        <ListGroup>
          {shown.slice(0, most).map((p) => {
            const done = isOpened(p.email);
            const site = websiteOf(p);
            const actions: RowAction[] = [
              ...(done ? [{ label: 'Mark as not opened', onSelect: () => onUnmark([p]) }] : []),
              ...(site ? [{ label: 'Visit website', onSelect: () => { window.open(site, '_blank', 'noopener'); } }] : []),
            ];
            return (
              <ListRow
                key={p.email}
                title={p.fields.first_name || p.email}
                subtitle={p.fields.first_name ? p.email : p.fields.store_name}
                trailing={done ? <span className="text-xs font-medium text-success">Opened</span> : <Button type="button" size="sm" variant="outline" disabled={stopped} onClick={() => onOpen(p)} aria-label={`Open the email to ${p.email}`}>Open</Button>}
                actions={actions}
              />
            );
          })}
        </ListGroup>
      )}
      {shown.length > most && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => setMost(most + 100)}>Show more</Button>}
    </section>
  );
}
