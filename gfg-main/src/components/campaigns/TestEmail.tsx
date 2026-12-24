import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api';
import type { EmailSetting } from '@/components/campaigns/EmailEditor';
import { LivePreview } from '@/components/campaigns/LivePreview';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { useCurrentUser } from '@/lib/currentUser';
import { errorText } from '@/lib/format';

export interface TestEmailProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subject: string;
  html: string;
  note?: string;
  setting: EmailSetting;
}

/** See one email the way its readers do, and send it to yourself. */
export function TestEmail({ open, onOpenChange, title, subject, html, note, setting: { campaignId, people, mailboxes, sendTest } }: TestEmailProps) {
  const id = useId();
  const me = useCurrentUser();
  const [from, setFrom] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mailbox = mailboxes.find((m) => m.id === from) ?? mailboxes[0];

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const { to } = await (sendTest ?? ((email) => api.sendCampaignTest(campaignId!, email)))({ subject, body_html: html, account_id: mailbox.id });
      onOpenChange(false);
      toast({ title: 'Test sent', description: `It’s on its way to ${to}.` });
    } catch (e) {
      setError(errorText(e));
    }
    setSending(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      footer={<Button disabled={sending || !mailbox || (!campaignId && !sendTest)} onClick={send}>{sending ? 'Sending…' : 'Send me a test'}</Button>}
    >
      <div className="space-y-4">
        <LivePreview subject={subject} html={html} people={people} sender={mailbox} note={note} />
        {mailboxes.length > 1 && (
          <div>
            <label htmlFor={`${id}-from`} className="text-sm font-medium text-foreground">Send the test from</label>
            <Select id={`${id}-from`} className="mt-1.5" value={mailbox.id} onChange={(e) => setFrom(Number(e.target.value))}>
              {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
            </Select>
          </div>
        )}
        {mailbox
          ? <p className="text-xs text-muted-foreground">The test goes to {me?.email ?? 'the address you sign in with'}, with [Test] in front of the subject.</p>
          : <p className="text-sm text-muted-foreground">You need an active mailbox to send a test. <Link to="/accounts" className="font-medium text-foreground underline underline-offset-2">Open Sender Accounts</Link></p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  );
}
