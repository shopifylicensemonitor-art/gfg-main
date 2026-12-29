import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { QuickDraft } from '@/components/quicksend/draft';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow, type RowAction } from '@/components/ui/list-row';
import type { ChangeQuick } from '@/hooks/useQuickDraft';
import { websiteOf, type Person } from '@/lib/quickPeople';
import { cn } from '@/lib/utils';
import { useKept } from '@/lib/keepPlace';

const PAGE = 25;
const SIZE_MOST = 100;

/** How "Open in my email app" writes its emails: one each or in groups, and who else gets a copy. */
export function MailSettings({ draft, onChange }: { draft: QuickDraft; onChange: ChangeQuick }) {
  const id = useId();
  const { mail } = draft;
  const [open, setOpen] = useKept('copies-open', false);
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

/** Who's still waiting, and below it the ones you've sent. */
export function OpenList({ people, isOpened, onOpen, onUnmark, stopped }: OpenListProps) {
  const [showSent, setShowSent] = useKept('sent-open', false);
  const [most, setMost] = useKept('people-shown', { waiting: PAGE, sent: PAGE });
  const sent = people.filter((p) => isOpened(p.email));
  const waiting = people.filter((p) => !isOpened(p.email));

  const list = (which: 'waiting' | 'sent', rows: Person[]) => (
    <>
      <ListGroup>
        {rows.slice(0, most[which]).map((p) => {
          const site = websiteOf(p);
          const actions: RowAction[] = [
            ...(which === 'sent' ? [{ label: 'Move back to waiting', onSelect: () => onUnmark([p]) }] : []),
            ...(site ? [{ label: 'Visit website', onSelect: () => { window.open(site, '_blank', 'noopener'); } }] : []),
          ];
          return (
            <ListRow
              key={p.email}
              title={p.fields.first_name || p.email}
              subtitle={p.fields.first_name ? p.email : p.fields.store_name}
              trailing={which === 'waiting' && <Button type="button" size="sm" variant="outline" disabled={stopped} onClick={() => onOpen(p)} aria-label={`Open the email to ${p.email}`}>Open</Button>}
              actions={actions}
            />
          );
        })}
      </ListGroup>
      {rows.length > most[which] && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => setMost({ ...most, [which]: most[which] + 100 })}>Show more</Button>}
    </>
  );

  return (
    <div className="space-y-6">
      <section aria-label="Waiting">
        <h3 role="status" className="mb-2 text-sm font-semibold text-foreground">{waiting.length > 0 ? `${waiting.length.toLocaleString()} left to send` : 'Nobody left to send to'}</h3>
        {waiting.length > 0 && list('waiting', waiting)}
      </section>
      {sent.length > 0 && (
        <section aria-label="Sent">
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 flex-1">
              <button type="button" aria-expanded={showSent} onClick={() => setShowSent(!showSent)} className="flex min-h-11 w-full items-center gap-2 rounded text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Sent <span className="font-normal text-muted-foreground">{sent.length.toLocaleString()}</span>
                <ChevronDown aria-hidden="true" className={cn('h-4 w-4 text-muted-foreground transition-transform', showSent && 'rotate-180')} />
              </button>
            </h3>
            {showSent && <Button type="button" size="sm" variant="ghost" className="-mr-3" onClick={() => onUnmark(sent)}>Move all back</Button>}
          </div>
          {showSent && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">You opened these in your email app. Peak Xender can’t see if you pressed Send there.</p>
              {list('sent', sent)}
            </>
          )}
        </section>
      )}
    </div>
  );
}
