import { useId, useState } from 'react';
import { BookmarkPlus } from 'lucide-react';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { hasText } from '@/lib/emailHtml';
import { errorText } from '@/lib/format';

/** Keeps the message under Templates, to use again. */
export function SaveTemplate({ subject, html }: { subject: string; html: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!hasText(html)) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createTemplate({ name: name.trim(), subject: subject.trim() || name.trim(), body_html: html });
      setOpen(false);
      toast({ title: 'Template saved', description: name.trim() });
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  return (
    <>
      <Button type="button" variant="ghost" className="w-full sm:-ml-3 sm:w-auto" onClick={() => { setName(subject.slice(0, 80)); setError(null); setOpen(true); }}><BookmarkPlus /> Save as a template</Button>
      <Sheet open={open} onOpenChange={setOpen} title="Save as a template" desktop="center" footer={<Button type="submit" form={id} disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save template'}</Button>}>
        <form id={id} onSubmit={save}>
          <label htmlFor={`${id}-name`} className="text-sm font-medium text-foreground">Name</label>
          <Input id={`${id}-name`} className="mt-1.5" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} aria-describedby={`${id}-hint`} />
          <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground">Only you see this.</p>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </form>
      </Sheet>
    </>
  );
}
