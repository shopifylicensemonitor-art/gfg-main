import { useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import type { CampaignReview } from '@/api';
import { peopleText } from '@/components/campaigns/actions';
import { CheckAddresses } from '@/components/campaigns/Basics';
import { dayOf, subjectOf, versionName, type CampaignDraft } from '@/components/campaigns/draft';
import type { EmailSetting } from '@/components/campaigns/EmailEditor';
import { SenderOffNotice } from '@/components/campaigns/SenderOffNotice';
import { TestEmail } from '@/components/campaigns/TestEmail';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonRows } from '@/components/ui/skeleton';
import { hasText } from '@/lib/emailHtml';
import { count } from '@/lib/format';
import { fieldLabel } from '@/lib/personalise';
import { durationText, scheduleText } from '@/lib/schedule';
import { checkSpam } from '@/lib/spamCheck';
import { whenText } from '@/lib/time';

export type StepId = 'basics' | 'email' | 'followups' | 'schedule' | 'review';

/** Every email of the campaign, in the order people get them. */
function emailsOf(draft: CampaignDraft) {
  const several = draft.versions.length > 1;
  return [
    ...draft.versions.map((v, i) => ({
      title: several ? `First email, version ${versionName(i)}` : 'First email',
      day: 1, subject: subjectOf(draft, -1, i), html: v.body_html, step: 'email' as StepId, reply: false,
    })),
    ...draft.followUps.map((f, i) => ({
      title: `Follow-up ${i + 1}`, day: dayOf(draft, i), subject: subjectOf(draft, i), html: f.body_html, step: 'followups' as StepId, reply: true,
    })),
  ];
}

function skippedText({ skipped }: CampaignReview): string {
  const parts = [
    skipped.unsubscribed > 0 && `${skipped.unsubscribed.toLocaleString()} unsubscribed`,
    skipped.invalid + skipped.malformed > 0 && `${(skipped.invalid + skipped.malformed).toLocaleString()} with an address that doesn’t work`,
    skipped.duplicate > 0 && count(skipped.duplicate, 'duplicate'),
  ].filter(Boolean);
  return parts.length > 0 ? `Left out: ${parts.join(', ')}.` : '';
}

/** Things that don't stop the launch, but that you'd want to know. */
function notesOf(draft: CampaignDraft, review: CampaignReview) {
  const notes: { text: ReactNode; fix?: StepId; check?: boolean }[] = [];
  if (review.unchecked > 0) {
    notes.push({ text: `${count(review.unchecked, 'address hasn’t', 'addresses haven’t')} been checked. The ones that don’t exist bounce, and bounces hurt your mailboxes.`, check: true });
  }
  if (review.risky > 0) notes.push({ text: `${count(review.risky, 'address looks', 'addresses look')} risky and may bounce.` });
  for (const m of review.missing) {
    notes.push({
      text: (
        <>
          {count(m.people, 'person has', 'people have')} no {fieldLabel(m.field).toLowerCase()} and {!m.shows ? 'will read nothing there' : m.people > 1 ? <>will read part of their address instead, like “{m.shows}”</> : <>will read “{m.shows}”</>}.
          {' '}To choose what they read, write it like <code className="whitespace-nowrap text-xs">{`{{${m.field}|there}}`}</code>.
        </>
      ),
      fix: 'email',
    });
  }
  for (const e of emailsOf(draft)) {
    if (!hasText(e.html)) {
      if (e.subject.trim()) notes.push({ text: `${e.title} has no message, only a subject.`, fix: e.step });
      continue;
    }
    if (!e.subject.trim()) notes.push({ text: `${e.title} has no subject.`, fix: e.step });
    const { issues, rating } = checkSpam(e.subject, e.html, { reply: e.reply });
    const optOut = issues.some((i) => i.id === 'no-unsubscribe');
    if (optOut && !e.reply) notes.push({ text: `${e.title}: there’s no way to unsubscribe. Marketing email needs one in the US, UK and EU.`, fix: e.step });
    if (rating !== 'good' && issues.length > (optOut ? 1 : 0)) notes.push({ text: `${e.title}: it could end up in spam. The spam check under it has tips.`, fix: e.step });
  }
  const unread = review.senders.filter((s) => s.type === 'smtp');
  if (unread.length > 0 && draft.followUps.length > 0) {
    notes.push({ text: `Replies to ${unread.map((s) => s.email).join(', ')} can’t be read here, so follow-ups go out even after an answer. Mark people as replied on the campaign’s page.` });
  }
  return notes;
}

const Fact = ({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) => (
  <div className="flex items-start gap-3 px-4 py-3">
    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[5rem_1fr] sm:gap-4">
      <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground sm:mt-0">{children}</dd>
    </div>
    <button type="button" onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`} className="-my-2 -mr-2 h-10 shrink-0 rounded px-2 text-sm font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Edit</button>
  </div>
);

interface ReviewProps {
  draft: CampaignDraft;
  setting: EmailSetting;
  /** null while it loads. */
  review: CampaignReview | null;
  error: string | null;
  onReload: () => Promise<void>;
  onEdit: (step: StepId) => void;
}

/** The last step: what happens when you launch, what's still missing, and a test. */
export function Review({ draft, setting, review, error, onReload, onEdit }: ReviewProps) {
  const [shown, setShown] = useState<number | null>(null);
  const emails = emailsOf(draft);

  if (error) return <EmptyState icon={AlertTriangle} title="Couldn’t check the campaign" description={error} action={<Button variant="outline" onClick={onReload}>Try again</Button>} />;
  if (!review) return <SkeletonRows />;

  const notes = notesOf(draft, review);
  const { senders, people, problems } = review;
  const left = skippedText(review);
  const starts = whenText(review.first_send_at);
  const open = emails[shown ?? 0];

  return (
    <div className="space-y-6">
      <SenderOffNotice />

      {problems.length > 0 && (
        <section aria-label="Before you can launch" className="rounded-xl border border-destructive/40 bg-destructive/5">
          <h3 className="px-4 pt-3 text-sm font-semibold text-foreground">Before you can launch</h3>
          <ul className="divide-y divide-border">
            {problems.map((p) => (
              <li key={p.message} className="flex items-center gap-3 px-4 py-2.5">
                <p className="min-w-0 flex-1 text-sm text-foreground">{p.message}</p>
                <Button size="sm" variant="outline" aria-label={`Fix: ${p.message}`} onClick={() => onEdit(p.step)}>Fix</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <dl className="divide-y divide-border rounded-xl border border-border bg-card">
        <Fact label="To" onEdit={() => onEdit('basics')}>
          {people > 0 ? peopleText(people, draft.contact_list) : 'Nobody yet'}
          {left && <span className="mt-0.5 block text-xs text-muted-foreground">{left}</span>}
        </Fact>
        <Fact label="From" onEdit={() => onEdit('basics')}>
          {senders.length === 0 ? 'No mailbox yet' : senders.map((s) => <span key={s.id} className="block break-all">{s.email}</span>)}
        </Fact>
        <Fact label="When" onEdit={() => onEdit('schedule')}>
          {scheduleText(draft)}
          {people > 0 && senders.length > 0 && (
            <span className="mt-0.5 block text-xs text-muted-foreground">
              The first email starts {starts === 'now' ? 'right after you launch' : starts}. Reaching everyone takes {durationText(review.minutes, review.sending_days)}.
            </span>
          )}
        </Fact>
      </dl>

      {notes.length > 0 && (
        <section aria-label="Worth a look">
          <h3 className="mb-2 text-sm font-semibold text-foreground">Worth a look</h3>
          <ul className="divide-y divide-border rounded-xl border border-warning/30 bg-warning/5">
            {notes.map((note, i) => (
              <li key={i} className="flex flex-col items-start gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
                <p className="min-w-0 flex-1 break-words text-sm text-foreground">{note.text}</p>
                {note.check && <CheckAddresses list={draft.contact_list} onDone={onReload} />}
                {note.fix && <Button size="sm" variant="outline" onClick={() => onEdit(note.fix!)}>Edit</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Emails">
        <h3 className="text-sm font-semibold text-foreground">{emails.length > 1 ? 'Emails' : 'Email'}</h3>
        <p className="mb-2 mt-0.5 text-xs text-muted-foreground">Open {emails.length > 1 ? 'one' : 'it'} to preview it or send a test.</p>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {emails.map((e, i) => (
            <button key={e.title} type="button" onClick={() => setShown(i)} disabled={!hasText(e.html) && !e.subject.trim()} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:hover:bg-transparent">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{e.title}</span>
                <span className="block truncate text-xs text-muted-foreground">Day {e.day}: {e.subject || 'no subject'}</span>
              </span>
              {hasText(e.html) || e.subject.trim()
                ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                : <span className="shrink-0 text-sm text-muted-foreground">Empty</span>}
            </button>
          ))}
        </div>
      </section>
      <TestEmail open={shown !== null} onOpenChange={(o) => { if (!o) setShown(null); }} title={open.title} subject={open.subject} html={open.html} setting={setting} />
    </div>
  );
}
