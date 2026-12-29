import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutTemplate } from 'lucide-react';
import { api, type Template } from '@/api';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonRows } from '@/components/ui/skeleton';
import { excerpt } from '@/lib/emailHtml';
import { errorText } from '@/lib/format';

/** Start an email from one of your templates. */
export function TemplatePicker({ onPick }: { onPick: (template: Template) => void }) {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    api.getTemplates().then((t) => { setTemplates(t); setError(null); }).catch((e) => setError(errorText(e)));
  }, [open]);

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><LayoutTemplate /> Template</Button>
      <Sheet open={open} onOpenChange={setOpen} title="Use a template" description="It replaces what you’ve written here.">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!templates && !error && <SkeletonRows rows={3} />}
        {templates?.length === 0 && (
          <EmptyState icon={LayoutTemplate} title="No templates yet" description="Save an email you use often as a template." action={<Button asChild variant="outline"><Link to="/templates">Open Templates</Link></Button>} />
        )}
        {templates && templates.length > 0 && (
          <ListGroup>
            {templates.map((t) => <ListRow key={t.id} title={t.name} subtitle={t.subject || excerpt(t.body_html, 80)} onClick={() => { setOpen(false); onPick(t); }} />)}
          </ListGroup>
        )}
      </Sheet>
    </>
  );
}
