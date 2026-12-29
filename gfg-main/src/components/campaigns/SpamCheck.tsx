import { useMemo, useState } from 'react';
import { ChevronDown, ShieldAlert, ShieldCheck } from 'lucide-react';
import { count } from '@/lib/format';
import { checkSpam, type SpamSeverity } from '@/lib/spamCheck';
import { cn } from '@/lib/utils';

const RATING = {
  good: { label: 'Looks fine', tone: 'text-success', icon: ShieldCheck },
  fair: { label: 'Could end up in spam', tone: 'text-warning', icon: ShieldAlert },
  poor: { label: 'Likely to end up in spam', tone: 'text-destructive', icon: ShieldAlert },
};
const DOT: Record<SpamSeverity, string> = { high: 'bg-destructive', medium: 'bg-warning', low: 'bg-muted-foreground/60' };

/** How likely an email is to land in spam, and what to change. Updates as you type. */
export function SpamCheck({ subject, html, reply }: { subject: string; html: string; reply?: boolean }) {
  const report = useMemo(() => checkSpam(subject, html, { reply }), [subject, html, reply]);
  const [open, setOpen] = useState(false);
  const { label, tone, icon: Icon } = RATING[report.rating];
  const clean = report.issues.length === 0;

  return (
    <div className="rounded-xl border border-border bg-card">
      <button type="button" aria-expanded={open} disabled={clean} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Icon aria-hidden="true" className={cn('h-5 w-5 shrink-0', tone)} />
        <span className="min-w-0 flex-1 text-sm text-foreground"><span className="sr-only">Spam check: </span>{label}</span>
        {!clean && <span className="text-xs text-muted-foreground">{count(report.issues.length, 'tip')}</span>}
        {!clean && <ChevronDown aria-hidden="true" className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />}
      </button>
      {open && !clean && (
        <ul className="space-y-3 border-t border-border px-3 py-3">
          {report.issues.map((issue) => (
            <li key={issue.id} className="flex gap-2.5 text-sm">
              <span aria-hidden="true" className={cn('mt-2 h-1.5 w-1.5 shrink-0 rounded-full', DOT[issue.severity])} />
              <p className="min-w-0 break-words text-foreground">{issue.message} <span className="text-muted-foreground">{issue.fix}</span></p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
