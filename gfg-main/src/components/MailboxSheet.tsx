import { useEffect, useId, useState, type FormEvent } from 'react';
import { api, type Account, type MailboxAlias } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/format';

interface MailboxSheetProps {
  account: Account | null;
  /** All your mailboxes: answers may go to any of them. */
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
}

/** The name and address people see, and where their answers go. */
export function MailboxSheet({ account, accounts, onClose, onSaved }: MailboxSheetProps) {
  const id = useId();
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [aliases, setAliases] = useState<MailboxAlias[]>([]);
  const [looking, setLooking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gmail = account?.type === 'oauth';

  useEffect(() => {
    if (!account) return;
    let current = true;
    setName(account.display_name || '');
    setFrom(account.send_as || account.email);
    setReplyTo(account.reply_to || '');
    setAliases(account.aliases || []);
    setError(null);
    if (account.type !== 'oauth') return;
    setLooking(true);
    api.refreshAliases(account.id)
      .then(({ aliases: found }) => {
        if (!current) return;
        setAliases(found);
        // One that Gmail no longer has can't stay chosen.
        setFrom((now) => (now === account.email || found.some((a) => a.email === now) ? now : account.email));
      }, (e) => { if (current) setError(errorText(e)); })
      .finally(() => { if (current) setLooking(false); });
    return () => { current = false; };
  }, [account]);

  if (!account) return null;
  const own = [...new Set([account.email, ...aliases.map((a) => a.email), ...accounts.flatMap((a) => [a.email, ...(a.aliases || []).map((x) => x.email)])])];
  const answersTo = replyTo || from;
  const readable = accounts.some((a) => a.type === 'oauth' && a.email === answersTo);
  const preset = aliases.find((a) => a.email === from)?.name;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.updateAddresses(account.id, { send_as: from === account.email ? '' : from, reply_to: replyTo });
      if (name.trim() !== (account.display_name || '')) await api.updateDisplayName(account.id, name.trim());
      toast({ title: 'Saved', description: `Emails go out from ${from}.` });
      onSaved();
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
    setSaving(false);
  };

  const label = 'text-sm font-medium text-foreground';
  const hint = 'mt-1.5 text-xs text-muted-foreground';
  return (
    <Sheet
      open
      onOpenChange={(open) => { if (!open && !saving) onClose(); }}
      title="Name and addresses"
      description={account.email}
      desktop="center"
      footer={<><Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button><Button type="submit" form={id} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}
    >
      <form id={id} onSubmit={save} className="space-y-5 pt-2">
        <div>
          <label htmlFor={`${id}-name`} className={label}>Name people see</label>
          <Input id={`${id}-name`} className="mt-1.5" maxLength={120} autoComplete="off" placeholder={preset || 'Your name or business'} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {gmail && (
          <div>
            <label htmlFor={`${id}-from`} className={label}>Send from</label>
            <Select id={`${id}-from`} className="mt-1.5" value={from} onChange={(e) => setFrom(e.target.value)} aria-describedby={`${id}-from-hint`}>
              {[account.email, ...aliases.map((a) => a.email)].map((a) => <option key={a}>{a}</option>)}
            </Select>
            <p id={`${id}-from-hint`} role="status" className={hint}>
              {looking ? 'Asking Gmail for your other addresses…' : aliases.length > 0
                ? 'These are the addresses you verified in Gmail under “Send mail as”.'
                : 'To send from another address, add it in Gmail on a computer: Settings, Accounts and Import, “Send mail as”. Once Gmail has verified it, it shows up here.'}
            </p>
          </div>
        )}
        <div>
          <label htmlFor={`${id}-reply`} className={label}>Answers go to</label>
          <Select id={`${id}-reply`} className="mt-1.5" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} aria-describedby={`${id}-reply-hint`}>
            <option value="">The address it sends from</option>
            {own.map((a) => <option key={a}>{a}</option>)}
          </Select>
          <p id={`${id}-reply-hint`} className={hint}>
            {readable
              ? 'Answers show up in your Inbox here, and stop that person’s follow-ups.'
              : `Peak Xender reads answers in Gmail. If ${answersTo} isn’t forwarded to a Gmail you connected, choose that Gmail here, or you won’t see answers and follow-ups keep going.`}
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </Sheet>
  );
}
