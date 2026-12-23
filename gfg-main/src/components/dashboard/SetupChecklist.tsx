import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import type { DashboardData } from '@/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Setup = DashboardData['setup'];

const STEPS: { id: keyof Setup; title: string; hint: string; button: string; to: string }[] = [
  { id: 'mailbox', title: 'Connect a mailbox', hint: 'Gmail, or any mailbox with SMTP.', button: 'Connect', to: '/accounts' },
  { id: 'contacts', title: 'Import contacts', hint: 'Upload a CSV or paste addresses.', button: 'Import', to: '/contacts?import=1' },
  { id: 'campaign', title: 'Create a campaign', hint: 'Write one email and add follow-ups.', button: 'Create', to: '/campaigns?new=1' },
];

/** First run: the three things to do before anything can be sent. Goes away once all are done. */
export function SetupChecklist({ setup, onHide }: { setup: Setup; onHide: () => void }) {
  const done = STEPS.filter((s) => setup[s.id]).length;
  const next = STEPS.find((s) => !setup[s.id])?.id;

  return (
    <section aria-label="Get ready to send" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center gap-3 py-2 pl-4 pr-2">
        <h2 className="flex-1 text-base font-semibold text-foreground">Get ready to send</h2>
        <p className="text-sm text-muted-foreground">{done} of {STEPS.length} done</p>
        <Button variant="ghost" size="icon" onClick={onHide} aria-label="Hide this checklist" className="text-muted-foreground"><X /></Button>
      </div>
      <ol className="divide-y divide-border border-t border-border">
        {STEPS.map((s, i) => {
          const isDone = setup[s.id];
          return (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-medium',
                  isDone ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground',
                )}
              >
                {isDone ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('text-sm font-medium', isDone ? 'text-muted-foreground' : 'text-foreground')}>
                  {s.title}{isDone && <span className="sr-only"> (done)</span>}
                </p>
                {!isDone && <p className="text-xs text-muted-foreground">{s.hint}</p>}
              </div>
              {!isDone && (
                <Button asChild size="sm" variant={s.id === next ? 'default' : 'outline'}>
                  <Link to={s.to} aria-label={s.title}>{s.button}</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
