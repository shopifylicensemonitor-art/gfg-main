import { useId, useState } from 'react';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { errorText } from '@/lib/format';
import type { Person } from '@/lib/quickPeople';
import { MOST } from '@/components/quicksend/draft';

const AT_ONCE = 1000;

interface BigListProps {
  /** Too many for one Quick Send; null when there's nothing to ask. */
  people: Person[] | null;
  name: string;
  onClose: () => void;
  /** It's a saved list now. */
  onSaved: (name: string) => Promise<void>;
}

/** A list too long for one Quick Send becomes a saved list, to send in parts or with a campaign. */
export function BigList({ people, name: suggested, onClose, onSaved }: BigListProps) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = (typed ?? suggested).trim();
  const busy = done !== null;
  const total = people?.length ?? 0;

  const save = async () => {
    setError(null);
    setDone(0);
    try {
      for (let i = 0; i < total; i += AT_ONCE) {
        await api.importBulkContacts(name, people!.slice(i, i + AT_ONCE).map(({ email, fields }) => ({ email, fields })));
        setDone(Math.min(total, i + AT_ONCE));
      }
      await onSaved(name);
      setTyped(null);
    } catch (e) {
      setError(`${errorText(e)} Try again: people already saved aren’t added twice.`);
    }
    setDone(null);
  };

  return (
    <Sheet
      open={people !== null}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}
      title={`${total.toLocaleString()} people is a lot at once`}
      description={`Quick Send holds ${MOST.toLocaleString()}. Save them as a contact list, then send it in parts or use a campaign.`}
      desktop="center"
      footer={<><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy || !name} onClick={save}>{busy ? `Saving ${done!.toLocaleString()} of ${total.toLocaleString()}` : 'Save as a list'}</Button></>}
    >
      <label htmlFor={id} className="text-sm font-medium text-foreground">Name of the list</label>
      <Input id={id} className="mt-1.5" value={typed ?? suggested} maxLength={120} disabled={busy} onChange={(e) => setTyped(e.target.value)} />
      {busy && <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Saving" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done!}><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(done! / total) * 100}%` }} /></div>}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}
