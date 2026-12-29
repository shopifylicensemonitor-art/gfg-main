import { useId, useState, type FormEvent } from 'react';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';

interface SmtpSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `replies` is false when we couldn't find where its replies come in. */
  onConnected: (id: number, replies: boolean) => void;
}

const EMPTY = { email: '', name: '', host: '', port: '587', user: '', pass: '', ssl: false };

/** Connects a mailbox that isn't signed in through Google. The server checks it before saving. */
export function SmtpSheet({ open, onOpenChange, onConnected }: SmtpSheetProps) {
  const id = useId();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (changes: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...changes }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id: connected, replies } = await api.connectSmtp({
        email: form.email.trim(),
        smtp_host: form.host.trim(),
        smtp_port: Number(form.port) || 587,
        smtp_user: form.user.trim(),
        smtp_pass: form.pass,
        smtp_secure: form.ssl,
        display_name: form.name.trim() || undefined,
      });
      toast({ title: 'Mailbox connected', description: replies ? `${form.email.trim()} is ready to send, and replies show up in your Inbox here.` : `${form.email.trim()} is ready to send.` });
      setForm(EMPTY);
      onOpenChange(false);
      onConnected(connected, replies);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The mailbox could not be reached.');
    }
    setBusy(false);
  };

  const label = 'mb-1.5 block text-sm font-medium text-foreground';
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => { if (busy) return; setError(null); onOpenChange(o); }}
      title="Connect by SMTP"
      description="For your own domain, Zoho, Yahoo and other mailboxes. Your email provider has these details. We find where replies come in ourselves."
      desktop="center"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button type="submit" form={id} disabled={busy}>{busy ? 'Checking…' : 'Check and save'}</Button>
        </>
      }
    >
      <form id={id} onSubmit={save} className="space-y-4 pt-2">
        <div>
          <label htmlFor={`${id}-email`} className={label}>Email address</label>
          <Input id={`${id}-email`} type="email" required autoComplete="off" placeholder="you@yourdomain.com" value={form.email} onChange={(e) => set({ email: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${id}-name`} className={label}>Name people see <span className="font-normal text-muted-foreground">(optional)</span></label>
          <Input id={`${id}-name`} autoComplete="off" value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <div>
            <label htmlFor={`${id}-host`} className={label}>SMTP server</label>
            <Input id={`${id}-host`} required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="smtp.yourdomain.com" value={form.host} onChange={(e) => set({ host: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-port`} className={label}>Port</label>
            <Input
              id={`${id}-port`}
              required
              inputMode="numeric"
              pattern="[0-9]+"
              autoComplete="off"
              value={form.port}
              onChange={(e) => {
                const port = e.target.value.trim();
                set({ port, ...(port === '465' && { ssl: true }), ...((port === '587' || port === '25') && { ssl: false }) });
              }}
            />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-user`} className={label}>Username</label>
          <Input id={`${id}-user`} required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Often your email address" value={form.user} onChange={(e) => set({ user: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${id}-pass`} className={label}>Password</label>
          <Input id={`${id}-pass`} type="password" required autoComplete="new-password" value={form.pass} onChange={(e) => set({ pass: e.target.value })} aria-describedby={`${id}-pass-hint`} />
          <p id={`${id}-pass-hint`} className="mt-1.5 text-xs text-muted-foreground">Gmail and some others need an app password here, not your normal one.</p>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-foreground">
          <input
            type="checkbox"
            checked={form.ssl}
            // Keep the port in step: SSL/TLS means 465, STARTTLS means 587.
            onChange={(e) => set({ ssl: e.target.checked, ...(e.target.checked && form.port === '587' && { port: '465' }), ...(!e.target.checked && form.port === '465' && { port: '587' }) })}
            className="h-5 w-5 shrink-0 accent-primary"
          />
          Use SSL/TLS (needed for port 465)
        </label>
        {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      </form>
    </Sheet>
  );
}
