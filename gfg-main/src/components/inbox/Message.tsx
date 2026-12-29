import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Ban, ChevronDown, ChevronLeft, ExternalLink, MailOpen, Reply, Sparkles } from 'lucide-react';
import { api, type InboxMessageDetail } from '@/api';
import { AiKeySheet } from '@/components/AiKeySheet';
import { RichText } from '@/components/campaigns/RichText';
import { KindPill } from '@/components/inbox/KindPill';
import { senderName } from '@/components/inbox/kinds';
import { ActionBar, ActionBarSpacer } from '@/components/ui/action-bar';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { MoreMenu } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ToastAction } from '@/components/ui/toast';
import { showError, toast } from '@/hooks/use-toast';
import { useLive } from '@/hooks/useLive';
import { fieldLabel } from '@/lib/personalise';
import { whenText } from '@/lib/time';
import { asHtml, asPlain, hasText } from '@/lib/emailHtml';
import { cn } from '@/lib/utils';

/** Web addresses in an email can be tapped; everything else stays text. */
function WithLinks({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).map((part, i) => (i % 2 === 1
        ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="text-link underline underline-offset-2 [overflow-wrap:anywhere]">{part}</a>
        : part))}
    </>
  );
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="flex-1">{title}</span>
        <ChevronDown aria-hidden="true" className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}

/** What you know about them: their list, the campaign, and the columns you imported. */
function About({ m }: { m: InboxMessageDetail }) {
  const site = m.store_url && (/^https?:\/\//i.test(m.store_url) ? m.store_url : `https://${m.store_url}`);
  const rows: [string, ReactNode][] = [
    ...(m.contact_list ? [['Contact list', m.contact_list] as [string, ReactNode]] : []),
    ...(m.campaign ? [['Campaign', <Link key="c" to={`/campaigns/${m.campaign.id}`} className="text-link underline underline-offset-2">{m.campaign.name}</Link>] as [string, ReactNode]] : []),
    ...Object.entries(m.contact_fields ?? {}).filter(([, v]) => String(v ?? '').trim()).map(([field, value]) => [
      fieldLabel(field),
      site && String(value) === m.store_url ? <a key="s" href={site} target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 [overflow-wrap:anywhere]">{m.store_url} <ExternalLink aria-hidden="true" className="inline h-3.5 w-3.5" /></a> : String(value),
    ] as [string, ReactNode]),
  ];
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">They aren’t in any of your contact lists.</p>;
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(([name, value]) => (
        <div key={name} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="break-words text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An answer you haven't sent yet waits here until you close the app. */
const draftKey = (id: number) => `inbox-reply-${id}`;
const readDraft = (id: number) => { try { return sessionStorage.getItem(draftKey(id)) || ''; } catch { return ''; } };
const keepDraft = (id: number, text: string) => {
  try {
    if (text) sessionStorage.setItem(draftKey(id), text);
    else sessionStorage.removeItem(draftKey(id));
  } catch { /* it still lasts while this page is open */ }
};

interface MessageProps {
  id: number;
  /** Where "back" goes, with the filters. */
  back: string;
  /** Something changed that the list shows. */
  onChanged: () => void;
}

/** One reply in full, and your answer to it. */
export function Message({ id, back, onChanged }: MessageProps) {
  const field = useId();
  const navigate = useNavigate();
  const { data: m, error, reload } = useLive(useCallback(() => api.getInboxMessage(id), [id]));
  const [text, setText] = useState(() => asHtml(readDraft(id)));
  const [writing, setWriting] = useState(() => readDraft(id) !== '');
  const [busy, setBusy] = useState<'send' | 'ai' | null>(null);
  const [needsKey, setNeedsKey] = useState(false);
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(false);

  useEffect(() => {
    if (!m || seen.current) return;
    seen.current = true;
    if (!m.is_read) api.markInboxRead(id).then(onChanged, () => { /* it stays unread, nothing is lost */ });
  }, [m, id, onChanged]);

  const write = (next: string) => { setText(next); keepDraft(id, next); };
  const start = () => { setWriting(true); setTimeout(() => { document.getElementById(field)?.focus(); box.current?.scrollIntoView({ block: 'center' }); }); };

  const draft = async () => {
    if (!m) return;
    setBusy('ai');
    try {
      const { configured } = await api.getAIConfig();
      if (!configured) setNeedsKey(true);
      else {
        const { replyDraft } = await api.aiReplyDraft({ incomingSubject: m.subject || '', incomingBody: [m.text, m.quoted].filter(Boolean).join('\n\n'), senderEmail: m.sender_email, contactFields: m.contact_fields });
        const before = text;
        write(asHtml(replyDraft));
        setWriting(true);
        toast({ title: 'Written by AI. Read it through before you send it', ...(hasText(before) && { action: <ToastAction altText="Undo" onClick={() => write(before)}>Undo</ToastAction> }) });
      }
    } catch (e) {
      showError(e);
    }
    setBusy(null);
  };

  const send = async () => {
    setBusy('send');
    try {
      await api.replyToInboxMessage(id, asPlain(text), text);
      write('');
      setWriting(false);
      toast({ title: 'Answer sent' });
      await reload();
      onChanged();
    } catch (e) {
      showError(e);
    }
    setBusy(null);
  };

  const unread = async () => {
    try {
      await api.markInboxRead(id, false);
      onChanged();
      navigate(back);
    } catch (e) {
      showError(e);
    }
  };

  const backLink = <Link to={back} aria-label="Back to all replies" className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground lg:hidden"><ChevronLeft aria-hidden="true" className="h-5 w-5" /></Link>;

  if (!m) {
    return (
      <div>
        {backLink}
        {error ? <EmptyState icon={AlertTriangle} title="Couldn’t open this reply" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} />
          : <div role="status" aria-label="Loading" className="space-y-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-40 w-full" /></div>}
      </div>
    );
  }

  const name = senderName(m);
  return (
    <article aria-labelledby={`${field}-who`}>
      <header className="mb-4 flex items-start gap-1">
        {backLink}
        <div className="min-w-0 flex-1 pt-1.5 lg:pt-0">
          <h2 id={`${field}-who`} className={cn('font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]', name === m.sender_email ? 'text-base leading-6' : 'text-lg leading-7')}>{name}</h2>
          <p className="break-words text-xs text-muted-foreground">
            {name !== m.sender_email && <>{m.sender_email}<br /></>}
            <time dateTime={m.created_at} className="inline-block first-letter:uppercase">{whenText(m.created_at)}</time>{m.account_email && <>, to {m.account_email}</>}
          </p>
        </div>
        <MoreMenu
          label={`More actions for ${name}`}
          className="-mr-2 h-11 w-11"
          actions={[
            { label: 'Mark as unread', icon: MailOpen, onSelect: unread },
            ...(m.do_not_contact ? [] : [{ label: 'Don’t email them again', icon: Ban, destructive: true, onSelect: () => setAsking(true) }]),
          ]}
        />
      </header>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-4 py-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-base font-semibold text-foreground">{m.subject || 'No subject'}</h3>
            <KindPill kind={m.sentiment} />
          </div>
          <div className="max-w-[70ch] whitespace-pre-wrap break-words text-base leading-relaxed text-foreground">{m.text ? <WithLinks text={m.text} /> : <span className="text-muted-foreground">There’s no text in this email. It may have only a picture or an attachment, which you can see in Gmail.</span>}</div>
        </div>
        {m.quoted && <Fold title="Earlier emails"><div className="max-w-[70ch] whitespace-pre-wrap break-words text-sm text-muted-foreground">{m.quoted}</div></Fold>}
        <Fold title="About them"><About m={m} /></Fold>
      </div>

      {m.do_not_contact && <p className="mt-4 text-sm text-muted-foreground">They’re on your Do not contact list, so campaigns skip them. You can still answer.</p>}
      {m.sentiment === 'unsubscribe' && !m.do_not_contact && (
        <div className="mt-4 flex flex-col items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
          <p className="flex-1 text-sm text-foreground">It looks like they don’t want more emails.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>Don’t email them again</Button>
        </div>
      )}

      {m.replied_at && (
        <section aria-label="Your answer" className="mt-4 rounded-xl bg-primary/10 px-4 py-3">
          <p className="text-xs text-muted-foreground">You answered {whenText(m.replied_at)}</p>
          {m.reply_text && <p className="mt-1 max-w-[70ch] whitespace-pre-wrap break-words text-base text-foreground">{m.reply_text}</p>}
        </section>
      )}

      {writing && !m.reply_problem && (
        <div className="mt-5">
          <p className="text-sm font-medium text-foreground">Your answer</p>
          <div ref={box} className="mt-1.5 rounded-xl border border-input bg-card ring-ring has-[.rich-text:focus]:ring-2">
            <RichText id={field} label="Your answer" value={text} onChange={write} className="min-h-[160px]" />
          </div>
          <p id={`${field}-from`} className="mt-1.5 break-words text-xs text-muted-foreground">
            From {m.reply_from}{m.account_email ? '' : ', because the mailbox that got this was removed'}
          </p>
        </div>
      )}

      <ActionBarSpacer />
      <ActionBar className="lg:mt-4" error={m.reply_problem}>
        {m.reply_problem ? <Button asChild variant="outline"><Link to="/accounts">Open Sender Accounts</Link></Button> : (
          <>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={draft}><Sparkles /> {busy === 'ai' ? 'Writing…' : 'Draft with AI'}</Button>
            {writing
              ? <Button type="button" disabled={busy !== null || !hasText(text)} onClick={send}>{busy === 'send' ? 'Sending…' : 'Send answer'}</Button>
              : <Button type="button" onClick={start}><Reply /> {m.replied_at ? 'Answer again' : 'Answer'}</Button>}
          </>
        )}
      </ActionBar>

      <AiKeySheet open={needsKey} onOpenChange={setNeedsKey} />
      <ConfirmSheet
        open={asking}
        onOpenChange={setAsking}
        title={`Stop emailing ${name}?`}
        message={`${m.sender_email} goes on your Do not contact list. Campaigns skip them, and emails still waiting for them don’t go out. You can still answer this reply yourself.`}
        confirmLabel="Don’t email them again"
        onConfirm={async () => { await api.addSuppressions([m.sender_email]); await reload(); onChanged(); }}
      />
    </article>
  );
}
