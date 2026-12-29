import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api';
import type { EmailSetting } from '@/components/campaigns/EmailEditor';
import { LivePreview } from '@/components/campaigns/LivePreview';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Input } from '@/components/ui/input';
import { ListGroup } from '@/components/ui/list-row';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { useCurrentUser } from '@/lib/currentUser';
import { asPlain } from '@/lib/emailHtml';
import { errorText } from '@/lib/format';
import { useKept } from '@/lib/keepPlace';
import { mailLink } from '@/lib/mailLink';
import { openMail, whenLeft } from '@/lib/openMail';
import { parseFields, personalise } from '@/lib/personalise';

export interface TestEmailProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subject: string;
  html: string;
  note?: string;
  setting: EmailSetting;
}

/** See one email the way its readers do, and send a test of it. */
export function TestEmail({ open, onOpenChange, title, subject, html, note, setting: { campaignId, people, mailboxes, sendTest } }: TestEmailProps) {
  const id = useId();
  const me = useCurrentUser();
  /** null until you type one: your own address. */
  const [typed, setTyped] = useState<string | null>(null);
  const to = typed ?? me?.email ?? '';
  const [from, setFrom] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mailbox = mailboxes.find((m) => m.id === from) ?? mailboxes[0];
  const [way, setWay] = useKept<'here' | 'app'>('test-way', 'here');
  const canSend = Boolean(mailbox && (campaignId || sendTest));
  const app = way === 'app' || !canSend;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (app) {
      const read = (words: string) => personalise(words, people[0]?.email || to.trim(), parseFields(people[0]?.fields) as Record<string, string>, mailbox?.display_name || undefined);
      openMail(mailLink({ to: [to.trim()], subject: `[Test] ${read(subject)}`.trim(), text: read(asPlain(html)).trim() }));
      whenLeft((left) => { if (!left) setError('Your email app didn’t open. Set one up on this device, or send the test from here.'); });
      return;
    }
    setSending(true);
    setError(null);
    try {
      const sent = await (sendTest ?? ((email) => api.sendCampaignTest(campaignId!, email)))({ subject, body_html: html, account_id: mailbox.id, to: to.trim() });
      onOpenChange(false);
      toast({ title: 'Test sent', description: `It’s on its way to ${sent.to}.` });
    } catch (err) {
      setError(errorText(err));
    }
    setSending(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      footer={<Button type="submit" form={id} disabled={sending}>{app ? 'Open in my email app' : sending ? 'Sending…' : 'Send test'}</Button>}
    >
      <form id={id} onSubmit={send} className="space-y-4">
        <LivePreview subject={subject} html={html} people={people} sender={mailbox} note={note} />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-foreground">How to send it</legend>
          <ListGroup>
            <Choice name={`${id}-way`} title="From here" detail={canSend ? 'With one of your mailboxes, exactly as readers get it.' : 'Connect a mailbox under Sender Accounts first.'} checked={!app} disabled={!canSend} onChange={() => { setWay('here'); setError(null); }} />
            <Choice name={`${id}-way`} title="In my email app" detail="Opens written, and you press Send. As plain text, without colours, fonts or pictures." checked={app} onChange={() => { setWay('app'); setError(null); }} />
          </ListGroup>
          {mailboxes.length === 0 && <Link to="/accounts" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-link hover:underline">Open Sender Accounts</Link>}
        </fieldset>
        {!app && mailboxes.length > 1 && (
          <div>
            <label htmlFor={`${id}-from`} className="text-sm font-medium text-foreground">Send the test from</label>
            <Select id={`${id}-from`} className="mt-1.5" value={mailbox.id} onChange={(e) => setFrom(Number(e.target.value))}>
              {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.send_as || m.email}</option>)}
            </Select>
          </div>
        )}
        <div>
              <label htmlFor={`${id}-to`} className="text-sm font-medium text-foreground">Send the test to</label>
              <Input id={`${id}-to`} type="email" required inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} className="mt-1.5" value={to} onChange={(e) => { setTyped(e.target.value); setError(null); }} aria-describedby={`${id}-to-hint`} />
              <p id={`${id}-to-hint`} className="mt-1.5 text-xs text-muted-foreground">[Test] is added in front of the subject.</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </Sheet>
  );
}
