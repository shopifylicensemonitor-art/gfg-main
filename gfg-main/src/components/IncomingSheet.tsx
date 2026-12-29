import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, type Account } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/format';

interface IncomingSheetProps {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Where replies come in, for a mailbox that isn't Gmail. Usually found by itself; this is for when it isn't. */
export function IncomingSheet({ account, onClose, onSaved }: IncomingSheetProps) {
  const id = useId();
  const [form, setForm] = useState({ host: '', port: '993', user: '', pass: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  // On a phone it's below the part you see.
  useEffect(() => { if (error) problem.current?.scrollIntoView?.({ block: 'nearest' }); }, [error]);
  const set = (changes: Partial<typeof form>) => setForm((f) => ({ ...f, ...changes }));
  const accountId = account?.id;

  useEffect(() => {
    if (!account) return;
    setForm({ host: account.imap_host || '', port: String(account.imap_port || 993), user: account.imap_user || '', pass: '' });
    setError(null);
    // Only when another mailbox is opened: the list refreshing must not wipe what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  if (!account) return null;

  const save = async (data: Parameters<typeof api.saveIncoming>[1], done: { title: string; description: string }) => {
    setBusy(true);
    setError(null);
    try {
      await api.saveIncoming(account.id, data);
      toast(done);
      onSaved();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save({ host: form.host.trim(), port: Number(form.port) || 993, user: form.user.trim(), pass: form.pass },
      { title: 'Replies are on', description: `Answers to ${account.email} show up in your Inbox within a few minutes.` });
  };

  const label = 'mb-1.5 block text-sm font-medium text-foreground';
  return (
    <Sheet
      open
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      title="Set up replies"
      description={`Answers to ${account.email} show up in your Inbox here, and stop that person’s follow-ups. Your email provider calls this the incoming or IMAP server.`}
      desktop="center"
      footer={<><Button variant="outline" onClick={onClose} disabled={busy}>Not now</Button><Button type="submit" form={id} disabled={busy}>{busy ? 'Checking…' : 'Check and save'}</Button></>}
    >
      <form id={id} onSubmit={submit} className="space-y-4 pt-2">
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <div>
            <label htmlFor={`${id}-host`} className={label}>Incoming server</label>
            <Input id={`${id}-host`} required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="imap.yourdomain.com" value={form.host} onChange={(e) => set({ host: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-port`} className={label}>Port</label>
            <Input id={`${id}-port`} required inputMode="numeric" pattern="[0-9]+" autoComplete="off" value={form.port} onChange={(e) => set({ port: e.target.value.trim() })} />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-user`} className={label}>Username <span className="font-normal text-muted-foreground">(if it’s a different one)</span></label>
          <Input id={`${id}-user`} autoComplete="off" autoCapitalize="none" spellCheck={false} value={form.user} onChange={(e) => set({ user: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${id}-pass`} className={label}>Password <span className="font-normal text-muted-foreground">(if it’s a different one)</span></label>
          <Input id={`${id}-pass`} type="password" autoComplete="new-password" value={form.pass} onChange={(e) => set({ pass: e.target.value })} aria-describedby={`${id}-hint`} />
          <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground">Left empty, we use the username and password you send with.</p>
        </div>
        <p className="text-sm text-muted-foreground">We only read, and nothing in the mailbox changes. We open answers to your emails, mail from your contacts and notices that an email came back, not the rest.</p>
        {account.imap_host && (
          <Button type="button" variant="ghost" className="-ml-2 text-destructive" disabled={busy} onClick={() => save({ host: '' }, { title: 'Replies are off', description: `We no longer read ${account.email}.` })}>Stop reading replies</Button>
        )}
        {error && <p ref={problem} role="alert" className="break-words text-sm text-destructive">{error}</p>}
      </form>
    </Sheet>
  );
}
