import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Account, CampaignReview } from '@/api';
import { SendFrom } from '@/components/campaigns/SendFrom';
import { SenderOffNotice } from '@/components/campaigns/SenderOffNotice';
import { APP_MOST, type QuickDraft } from '@/components/quicksend/draft';
import { MailSettings, OpenList } from '@/components/quicksend/MailApp';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ListGroup } from '@/components/ui/list-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import type { ChangeQuick } from '@/hooks/useQuickDraft';
import { hasText } from '@/lib/emailHtml';
import { count } from '@/lib/format';
import { fieldLabel } from '@/lib/personalise';
import type { Person } from '@/lib/quickPeople';
import { durationText, zoneName } from '@/lib/schedule';
import { whenText } from '@/lib/time';

export type QuickReview = CampaignReview & { emails: string[] };

interface HowProps {
  draft: QuickDraft;
  onChange: ChangeQuick;
  accounts: Account[];
  zone: string;
  /** null while it loads. */
  review: QuickReview | null;
  error: string | null;
  onReload: () => void;
  onStep: (step: 'who' | 'message') => void;
  onLeaveOut: (field: string) => void;
  /** What stops it from going, if anything. */
  problem: { message: string; step?: 'who' | 'message' } | null;
  /** The people it can go to. */
  ready: Person[];
  /** Already opened in your mail app, for "Send from Peak Xender". */
  openedBefore: number;
  includeOpened: boolean;
  onIncludeOpened: (include: boolean) => void;
  isOpened: (email: string) => boolean;
  onOpen: (person: Person) => void;
  onUnmark: (people: Person[]) => void;
  auto: boolean;
  onAuto: (auto: boolean) => void;
  goalReached: boolean;
}

/** The last step: from your mailboxes, or in your own mail app. */
export function How(props: HowProps) {
  const { draft, onChange, accounts, zone, review, error, onReload, onStep, onLeaveOut, problem, ready } = props;
  const app = draft.way === 'app';

  const notes: { text: ReactNode; action?: ReactNode }[] = [];
  if (review && !(!app && draft.mail.grouped)) {
    for (const m of review.missing) {
      notes.push({
        text: <>{count(m.people, 'person has', 'people have')} no {fieldLabel(m.field).toLowerCase()} and {m.shows ? <>will read “{m.shows}”</> : 'will read nothing there'}.</>,
        action: m.people < ready.length ? <Button size="sm" variant="outline" onClick={() => onLeaveOut(m.field)}>Leave {m.people === 1 ? 'them' : `these ${m.people.toLocaleString()}`} out</Button> : undefined,
      });
    }
  }
  const edit = <Button size="sm" variant="outline" onClick={() => onStep('message')}>Edit</Button>;
  const written = hasText(draft.body_html);
  if (written && !draft.subject.trim()) notes.unshift({ text: 'This email has no subject.', action: edit });
  if (!written && draft.subject.trim()) notes.unshift({ text: 'This email has no message, only a subject.', action: edit });
  const optOut = /\{\{\s*unsubscribe_link/i.test(draft.body_html);
  if (app && !optOut) notes.push({ text: 'There’s no way to unsubscribe. Marketing email needs one in the US, UK and EU.', action: edit });
  if (!app && optOut) notes.push({ text: 'The unsubscribe link only works in emails Peak Xender sends, so it’s left out here. Add a line like “Reply stop and I won’t write again.”', action: edit });

  if (!app && !draft.mail.brand.trim() && /\{\{?\s*brand\s*\}/i.test(`${draft.subject} ${draft.body_html}`)) notes.push({ text: 'Your message uses {{brand}}, which is empty. Fill it in under “Copies and your name”.' });

  const skipped = review?.skipped;
  const left = skipped && [
    skipped.unsubscribed > 0 && `${skipped.unsubscribed.toLocaleString()} unsubscribed`,
    skipped.invalid + skipped.malformed > 0 && `${(skipped.invalid + skipped.malformed).toLocaleString()} with an address that doesn’t work`,
  ].filter(Boolean).join(' and ');
  const starts = review ? whenText(review.first_send_at) : '';

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="sr-only">How to send</legend>
        <ListGroup>
          <Choice name="quick-way" checked={app} onChange={() => onChange({ way: 'app' })} title="Send from Peak Xender" detail="Goes out by itself from your connected mailboxes, at their pace. Follow it under Campaigns." />
          <Choice name="quick-way" checked={!app} onChange={() => onChange({ way: 'mail' })} title="Open in my email app" detail="Opens each email already written in Gmail, Outlook or Mail on this device. You press Send." />
        </ListGroup>
      </fieldset>

      {error && <EmptyState icon={AlertTriangle} title="Couldn’t check the list" description={error} action={<Button variant="outline" onClick={onReload}>Try again</Button>} />}

      {problem && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-foreground">{problem.message}</p>
          {problem.step && <Button size="sm" variant="outline" onClick={() => onStep(problem.step!)}>Fix</Button>}
        </div>
      )}

      {app ? (
        <>
          <SenderOffNotice />
          <SendFrom accounts={accounts} picked={draft.sender_ids} onChange={(sender_ids) => onChange({ sender_ids })} />
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-foreground">When</legend>
            <ListGroup>
              <Choice name="quick-when" checked={!draft.hours} onChange={() => onChange({ hours: false })} title="Start now" detail="At any hour, until everyone has it" />
              <Choice name="quick-when" checked={draft.hours} onChange={() => onChange({ hours: true })} title="Only between certain hours" detail={`${zoneName(zone)}, every day`} />
              {draft.hours && (
                <div className="grid grid-cols-2 gap-3 px-4 py-3 sm:pr-[30%]">
                  <div>
                    <label htmlFor="quick-from" className="text-sm font-medium text-foreground">From</label>
                    <Input id="quick-from" type="time" className="mt-1.5" value={draft.start_time} onChange={(e) => { if (e.target.value) onChange({ start_time: e.target.value }); }} />
                  </div>
                  <div>
                    <label htmlFor="quick-until" className="text-sm font-medium text-foreground">Until</label>
                    <Input id="quick-until" type="time" className="mt-1.5" value={draft.end_time} onChange={(e) => { if (e.target.value) onChange({ end_time: e.target.value }); }} />
                  </div>
                </div>
              )}
            </ListGroup>
          </fieldset>
        </>
      ) : <MailSettings draft={draft} onChange={onChange} />}

      {!review && !error && !problem && <SkeletonRows rows={2} />}

      {review && ready.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {app && ready.length <= APP_MOST && review.senders.length > 0 && <>The first email goes {starts === 'now' ? 'right away' : starts}. Reaching {count(ready.length, 'person', 'people')} takes {durationText(review.minutes, review.sending_days)}. </>}
          {left && <>Left out: {left}.</>}
        </p>
      )}

      {app && props.openedBefore > 0 && (
        <ListGroup>
          <Choice type="checkbox" checked={props.includeOpened} onChange={(e) => props.onIncludeOpened(e.target.checked)} title={`Also send to the ${count(props.openedBefore, 'person', 'people')} you already opened`} detail="In your email app. They’re left out now, so nobody gets it twice." />
        </ListGroup>
      )}

      {notes.length > 0 && (
        <ul aria-label="Worth a look" className="divide-y divide-border rounded-xl border border-warning/30 bg-warning/5">
          {notes.map((note, i) => (
            <li key={i} className="flex flex-col items-start gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
              <p className="min-w-0 flex-1 break-words text-sm text-foreground">{note.text}</p>
              {note.action}
            </li>
          ))}
        </ul>
      )}

      {!app && review && ready.length > 0 && (
        <>
          {ready.some((p) => !props.isOpened(p.email)) && <ListGroup>
            <Choice type="checkbox" checked={props.auto} onChange={(e) => props.onAuto(e.target.checked)} title="Open the next one when I come back" detail="After you press Send in your email app and return here" />
          </ListGroup>}
          <OpenList people={ready} isOpened={props.isOpened} onOpen={props.onOpen} onUnmark={props.onUnmark} stopped={props.goalReached} />
        </>
      )}
    </div>
  );
}
