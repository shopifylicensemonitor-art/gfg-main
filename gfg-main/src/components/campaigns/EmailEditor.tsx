import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Send } from 'lucide-react';
import type { Account, SamplePerson, Template } from '@/api';
import { AiMenu } from '@/components/campaigns/AiMenu';
import type { Email } from '@/components/campaigns/draft';
import { LivePreview } from '@/components/campaigns/LivePreview';
import { RichText, type RichTextHandle } from '@/components/campaigns/RichText';
import { SpamCheck } from '@/components/campaigns/SpamCheck';
import { TemplatePicker } from '@/components/campaigns/TemplatePicker';
import { TestEmail } from '@/components/campaigns/TestEmail';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { Input } from '@/components/ui/input';
import { ToastAction } from '@/components/ui/toast';
import { showError, toast } from '@/hooks/use-toast';
import { asHtml, cleanHtml, hasText, isSimple } from '@/lib/emailHtml';
import { placeholdersFor } from '@/lib/personalise';
import { cn } from '@/lib/utils';

/** What goes in when you tap a chip: the same everywhere, or its own form in the message. */
interface Insert { label: string; text: string; html?: string }
const EXTRAS: Insert[] = [
  { label: 'Unsubscribe link', text: '{{unsubscribe_link}}', html: '<a href="{{unsubscribe_link}}">Unsubscribe</a>' },
  { label: 'Word choice', text: '{Hi|Hello}' },
];

/** What the email tools need to know about the campaign around them. */
export interface EmailSetting {
  campaignId: number | null;
  /** A few of the people who get it. */
  people: SamplePerson[];
  /** The active mailboxes it goes out from. */
  mailboxes: Account[];
  /** How a test goes out when there is no campaign, as in Quick Send. */
  sendTest?: (email: { subject: string; body_html: string; account_id: number; to?: string }) => Promise<{ to: string }>;
}

export interface EmailEditorProps {
  id: string;
  /** Names it in the test sheet, e.g. "Follow-up 1". */
  title: string;
  value: Email;
  onChange: (change: Partial<Email>) => void;
  /** 0 is the first email. */
  followUp?: number;
  /** What readers see as the subject, also when this one is left empty. */
  shownSubject: string;
  subjectHint?: string;
  setting: EmailSetting;
}

type View = 'write' | 'preview' | 'html';
const VIEWS: { id: View; label: string }[] = [{ id: 'write', label: 'Write' }, { id: 'preview', label: 'Preview' }, { id: 'html', label: 'HTML' }];

/** One email: its subject and message, with inserts, templates, AI, a preview and a spam check. */
export function EmailEditor({ id, title, value, onChange, followUp = 0, shownSubject, subjectHint, setting }: EmailEditorProps) {
  const { people, mailboxes } = setting;
  const [view, setView] = useState<View>(() => (isSimple(value.body_html) ? 'write' : 'html'));
  const [askSimple, setAskSimple] = useState(false);
  const [testing, setTesting] = useState(false);
  const newest = useRef(value);
  useEffect(() => { newest.current = value; }, [value]);
  const subject = useRef<HTMLInputElement>(null);
  const message = useRef<RichTextHandle>(null);
  const code = useRef<HTMLTextAreaElement>(null);
  const writingIn = useRef<'subject' | 'message'>('message');
  const inserts = useMemo<Insert[]>(() => [...placeholdersFor(people).map((p) => ({ label: p.label, text: p.token })), ...EXTRAS], [people]);

  const show = (next: View) => {
    if (next === 'write' && !isSimple(value.body_html)) setAskSimple(true);
    else setView(next);
  };

  /** Text from a template or AI. It can be taken back. */
  const replace = (change: Partial<Email>, said: string) => {
    const before = newest.current;
    const next = { ...change, ...(change.body_html !== undefined && { body_html: asHtml(change.body_html) }) };
    onChange(next);
    if (next.body_html !== undefined) setView((now) => (!isSimple(next.body_html!) ? 'html' : now === 'preview' ? 'write' : now));
    toast({ title: said, duration: 10_000, action: <ToastAction altText="Undo" onClick={() => onChange(before)}>Undo</ToastAction> });
  };

  /** Into the subject if that's where you were writing, else into the message. */
  const insert = ({ text, html }: Insert) => {
    const field = writingIn.current === 'subject' ? subject.current : code.current;
    if (!field) return message.current?.insert(html ?? text);
    field.focus();
    const [from, to] = [field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length];
    const put = field === code.current ? html ?? text : text;
    const next = field.value.slice(0, from) + put + field.value.slice(to);
    onChange(field === code.current ? { body_html: next } : { subject: next });
    requestAnimationFrame(() => field.setSelectionRange(from + put.length, from + put.length));
  };

  const copyCode = () => navigator.clipboard.writeText(value.body_html).then(() => { toast({ title: 'HTML copied' }); }, showError);

  const chips = inserts.map((i) => (
    <button
      key={i.text}
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => insert(i)}
      aria-label={`Insert ${i.label.toLowerCase()}`}
      className="group ml-1 flex h-11 shrink-0 items-center focus-visible:outline-none lg:h-9"
    >
      {/* Taller to tap than it looks. */}
      <span className="flex h-8 items-center rounded-full border border-border px-3 text-xs font-medium text-muted-foreground group-hover:bg-muted group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring">{i.label}</span>
    </button>
  ));

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${id}-subject`} className="text-sm font-medium text-foreground">Subject</label>
        <Input
          ref={subject}
          id={`${id}-subject`}
          className="mt-1.5"
          value={value.subject}
          maxLength={300}
          onFocus={() => { writingIn.current = 'subject'; }}
          onChange={(e) => onChange({ subject: e.target.value })}
          placeholder={followUp > 0 ? shownSubject || 'Re: your first subject' : 'A question about {{store_name}}'}
          aria-describedby={subjectHint ? `${id}-subject-hint` : undefined}
        />
        {subjectHint && <p id={`${id}-subject-hint`} className="mt-1.5 text-xs text-muted-foreground">{subjectHint}</p>}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span id={`${id}-message-label`} className="text-sm font-medium text-foreground">Message</span>
          <div className="flex gap-2">
            <TemplatePicker onPick={(t: Template) => replace({ body_html: t.body_html, ...(followUp === 0 && t.subject && { subject: t.subject }) }, `“${t.name}” inserted`)} />
            <AiMenu email={value} followUp={followUp} person={people[0]} onReplace={replace} />
          </div>
        </div>
        <div className="rounded-xl border border-input bg-card ring-ring has-[.rich-text:focus]:ring-2 has-[textarea:focus]:ring-2">
          <div role="tablist" aria-label="Message view" className="flex gap-4 border-b border-border px-3">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => show(v.id)}
                className={cn(
                  '-mb-px h-11 border-b-2 text-sm font-medium focus-visible:outline-none focus-visible:underline',
                  view === v.id ? 'border-link text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                  v.id === 'preview' && 'xl:hidden', // it's beside the form there
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
          {view === 'write' && (
            <RichText
              ref={message}
              id={`${id}-message`}
              label="Message"
              value={value.body_html}
              onChange={(body_html) => onChange({ body_html })}
              onFocus={() => { writingIn.current = 'message'; }}
              placeholder={followUp > 0 ? 'Hi {{first_name}}, did you get a chance to look at this?' : 'Hi {{first_name}},'}
              tools={<><span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />{chips}</>}
            />
          )}
          {view === 'html' && (
            <>
              <div className="flex overflow-x-auto border-b border-border px-1.5 py-1 [scrollbar-width:none] md:flex-wrap [&::-webkit-scrollbar]:hidden">
                <Button type="button" size="sm" variant="ghost" className="h-11 shrink-0 lg:h-9" disabled={!value.body_html} onClick={copyCode}><Copy /> Copy HTML</Button>
                {chips}
              </div>
              <textarea
                ref={code}
                aria-labelledby={`${id}-message-label`}
                spellCheck={false}
                value={value.body_html}
                onFocus={() => { writingIn.current = 'message'; }}
                onChange={(e) => onChange({ body_html: e.target.value })}
                className="block min-h-[260px] w-full resize-y rounded-b-xl bg-transparent px-3 py-3 font-mono text-[13px] leading-relaxed text-foreground outline-none"
              />
            </>
          )}
          {view === 'preview' && <div className="p-3"><LivePreview subject={shownSubject} html={value.body_html} people={people} sender={mailboxes[0]} /></div>}
        </div>
      </div>

      {hasText(value.body_html) && (
        <>
          <SpamCheck subject={shownSubject} html={value.body_html} reply={followUp > 0} />
          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setTesting(true)}><Send /> Send a test</Button>
        </>
      )}
      <TestEmail open={testing} onOpenChange={setTesting} title={title} subject={shownSubject} html={value.body_html} setting={setting} />

      <ConfirmSheet
        open={askSimple}
        onOpenChange={setAskSimple}
        title="Remove this email’s design?"
        message="It has its own styles or layout, which the simple editor can’t hold. Stay in HTML to keep it as it is."
        confirmLabel="Remove the design"
        cancelLabel="Stay in HTML"
        onConfirm={() => { onChange({ body_html: cleanHtml(value.body_html) }); setView('write'); }}
      />
    </div>
  );
}
