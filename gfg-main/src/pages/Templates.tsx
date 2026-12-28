import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, type Account, type Template } from '@/api';
import { AppShell } from '@/components/AppShell';
import { EmailEditor } from '@/components/campaigns/EmailEditor';
import { EmailBody } from '@/components/campaigns/EmailPreview';
import { PageHeading } from '@/components/PageHeader';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { showError, toast } from '@/hooks/use-toast';
import { asPlain, excerpt } from '@/lib/emailHtml';
import { errorText } from '@/lib/format';
import { useKept } from '@/lib/keepPlace';

interface TemplatesProps {
  requirePin?: (label: string, action: () => void) => void;
}

/** What's being written. id is null for a new one. */
interface Draft { id: number | null; name: string; subject: string; body_html: string }

function Form({ draft, onChange, onSave, onCancel, saving, mailboxes }: {
  draft: Draft; onChange: (next: Draft) => void; onSave: () => void; onCancel: () => void; saving: boolean; mailboxes: Account[];
}) {
  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <div>
        <label htmlFor="template-name" className="text-sm font-medium text-foreground">Name</label>
        <Input id="template-name" className="mt-1.5" value={draft.name} maxLength={120} onChange={(e) => onChange({ ...draft, name: e.target.value })} placeholder="Free website check" />
        <p className="mt-1.5 text-xs text-muted-foreground">Only you see this.</p>
      </div>
      <EmailEditor
        id="template"
        title={draft.name || 'Template'}
        value={draft}
        onChange={(change) => onChange({ ...draft, ...change })}
        shownSubject={draft.subject}
        setting={{ campaignId: null, people: [], mailboxes, sendTest: (email) => api.sendQuickTest(email) }}
      />
      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save template'}</Button>
      </div>
    </form>
  );
}

/** Emails to use again, in campaigns and Quick Send. */
export default function Templates({ requirePin }: TemplatesProps) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [mailboxes, setMailboxes] = useState<Account[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useKept<Draft | null>('draft', null);
  const [openId, setOpenId] = useKept<number | null>('open', null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Template | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    try {
      setTemplates(await api.getTemplates());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    load();
    api.getAccounts().then((all) => setMailboxes(all.filter((a) => a.status === 'active')), () => { /* only for a test email, which says so itself */ });
  }, [load]);

  const guard = (label: string, action: () => void) => (requirePin ? requirePin(label, action) : action());
  const edit = (t: Template) => { setOpenId(null); setDraft({ id: t.id, name: t.name, subject: t.subject, body_html: t.body_html }); window.scrollTo(0, 0); };
  const save = () => guard('save templates changes', async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast({ variant: 'destructive', title: 'Give the template a name' });
      document.getElementById('template-name')?.focus();
      return;
    }
    setSaving(true);
    try {
      const { id, name, subject, body_html } = draft;
      const values = { name: name.trim(), subject, body_html, body_plain: asPlain(body_html) };
      await (id === null ? api.createTemplate(values) : api.updateTemplate(id, values));
      toast({ title: 'Template saved', description: values.name });
      setDraft(null);
      await load();
    } catch (e) {
      showError(e);
    }
    setSaving(false);
  });
  const remove = (t: Template) => guard('delete outreach templates', () => { setRemoving(t); setAsking(true); });

  const open = templates?.find((t) => t.id === openId);
  const add = <Button onClick={() => setDraft({ id: null, name: '', subject: '', body_html: '' })}><Plus /> New template</Button>;

  return (
    <AppShell>
      <SEO title="Templates" description="Emails to use again in campaigns and Quick Send." noindex />
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <PageHeading description={draft ? (draft.id === null ? 'A new template.' : 'Changes count for new emails. Campaigns that already use it keep their text.') : 'Emails to use again in campaigns and Quick Send.'} />
          {!draft && templates && templates.length > 0 && add}
        </div>

        {draft ? <Form {...{ draft, saving, mailboxes }} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} />
          : error ? <EmptyState icon={AlertTriangle} title="Couldn’t load your templates" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} />
            : !templates ? <div role="status" aria-label="Loading" className="space-y-2">{[1, 2, 3].map((n) => <Skeleton key={n} className="h-16 w-full" />)}</div>
              : templates.length === 0 ? <EmptyState icon={FileText} title="No templates yet" description="Write an email once and use it again." action={add} />
                : (
                  <ListGroup>
                    {templates.map((t) => (
                      <ListRow
                        key={t.id}
                        title={t.name}
                        subtitle={[t.subject || 'No subject', excerpt(t.body_html, 80)].filter(Boolean).join(': ')}
                        onClick={() => setOpenId(t.id)}
                        actions={[
                          { label: 'Edit', icon: Pencil, onSelect: () => edit(t) },
                          { label: 'Delete', icon: Trash2, destructive: true, onSelect: () => remove(t) },
                        ]}
                      />
                    ))}
                  </ListGroup>
                )}
      </div>

      <Sheet open={Boolean(open)} onOpenChange={(o) => { if (!o) setOpenId(null); }} title={open?.name || ''} description={open ? `Subject: ${open.subject || 'none'}` : undefined} footer={open && <Button onClick={() => edit(open)}><Pencil /> Edit</Button>}>
        {open && <EmailBody fonts html={open.body_html} title={open.name} />}
      </Sheet>
      <ConfirmSheet
        open={asking}
        onOpenChange={setAsking}
        title={`Delete “${removing?.name}”?`}
        message="This can’t be undone. Campaigns that already use its text keep it."
        confirmLabel="Delete template"
        onConfirm={async () => {
          await api.deleteTemplate(removing!.id);
          toast({ title: 'Template deleted', description: removing!.name });
          await load();
        }}
      />
    </AppShell>
  );
}
