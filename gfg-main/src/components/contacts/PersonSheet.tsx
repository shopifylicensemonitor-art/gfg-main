import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { api, type ContactHistory, type ContactPerson } from '@/api';
import { EmailBody } from '@/components/campaigns/EmailPreview';
import { PersonPill } from '@/components/contacts/PersonPill';
import { Button } from '@/components/ui/button';
import { ListGroup } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { errorText } from '@/lib/format';
import { fieldLabel } from '@/lib/personalise';
import { websiteOf } from '@/lib/quickPeople';
import { whenText } from '@/lib/time';
import { cn } from '@/lib/utils';

function Sent({ email }: { email: ContactHistory['sends'][number] }) {
  const [open, setOpen] = useState(false);
  const when = email.sent_at ?? email.scheduled_at;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-foreground">{email.subject || 'No subject'}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{[email.campaign_name, when && whenText(when)].filter(Boolean).join(', ')}</span>
        </span>
        <StatusPill status={email.status} />
        <ChevronDown aria-hidden="true" className={cn('mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-2 px-4 pb-4">
          {email.error && <p className="break-words text-sm text-destructive">{email.error}</p>}
          {email.body ? <EmailBody fonts html={email.body} title={`Email: ${email.subject || 'No subject'}`} /> : <p className="text-sm text-muted-foreground">The text is written when it goes out.</p>}
        </div>
      )}
    </div>
  );
}

/** The address the check thinks was meant. */
const meant = (reason: string | null) => /Did you mean (\S+@\S+)\?/.exec(reason || '')?.[1];

interface PersonSheetProps {
  person: ContactPerson | null;
  onCorrect: (person: ContactPerson, email: string) => void;
  onClose: () => void;
  onRemove: (person: ContactPerson) => void;
  onBlock: (person: ContactPerson) => void;
}

/** Someone on a list: what you know about them, what you sent and what they answered. */
export function PersonSheet({ person, onClose, onCorrect, onRemove, onBlock }: PersonSheetProps) {
  const [history, setHistory] = useState<ContactHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Stays while the sheet slides away.
  const [shown, setShown] = useState(person);
  useEffect(() => {
    if (!person) return;
    let current = true;
    setShown(person);
    setHistory(null);
    setError(null);
    api.getContactHistory(person.email).then((h) => { if (current) setHistory(h); }, (e) => { if (current) setError(errorText(e)); });
    return () => { current = false; };
  }, [person]);

  if (!shown) return null;
  const fields = Object.entries(shown.fields).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v);
  const better = meant(shown.verify_reason);
  const site = websiteOf({ email: shown.email, fields: Object.fromEntries(fields), ok: true });

  return (
    <Sheet
      open={person !== null}
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={shown.email}
      footer={
        <div className="flex gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
          {!shown.do_not_contact && <Button variant="outline" onClick={() => onBlock(shown)}>Don’t email them</Button>}
          <Button variant="outline" onClick={() => onRemove(shown)}>Take off this list</Button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="space-y-2">
          <PersonPill person={shown} />
          {shown.verify_reason && <p className="text-sm text-muted-foreground">{`${shown.verify_reason.replace(/; /g, '. ')}.`.replace('?.', '?')}</p>}
          {better && <Button size="sm" variant="outline" className="h-auto min-h-11 whitespace-normal py-2 [overflow-wrap:anywhere] lg:min-h-9" onClick={() => onCorrect(shown, better)}>Change to {better}</Button>}
          {shown.do_not_contact && <p className="text-sm text-muted-foreground">Campaigns skip them, because they’re on your Do not contact list.</p>}
        </div>

        {(fields.length > 0 || site) && (
          <dl className="space-y-2 text-sm">
            {fields.map(([name, value]) => (
              <div key={name} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
                <dt className="text-muted-foreground">{fieldLabel(name)}</dt>
                <dd className="break-words text-foreground">{value}</dd>
              </div>
            ))}
            {site && (
              <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
                <dt className="text-muted-foreground">Website</dt>
                <dd><a href={site} target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 [overflow-wrap:anywhere]">{site.replace(/^https?:\/\//, '')}</a></dd>
              </div>
            )}
          </dl>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!history && !error && <div role="status" aria-label="Loading" className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-14 w-full" /></div>}
        {history && (
          <>
            {history.replies.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold text-foreground">Their replies</h3>
                <ListGroup>
                  {history.replies.map((r) => (
                    <Link key={r.id} to={`/inbox/${r.id}`} className="block px-4 py-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="line-clamp-2 break-words text-sm text-foreground">{r.text || r.subject || 'No text'}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground first-letter:uppercase">{whenText(r.created_at)}</span>
                    </Link>
                  ))}
                </ListGroup>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-semibold text-foreground">Emails to them</h3>
              {history.sends.length === 0 ? <p className="text-sm text-muted-foreground">None yet from Peak Xender.</p> : <ListGroup>{history.sends.map((s) => <Sent key={s.id} email={s} />)}</ListGroup>}
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}
