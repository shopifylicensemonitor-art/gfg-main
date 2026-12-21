import { useMemo, useState } from 'react';
import { ShieldCheck, ShieldAlert, ChevronDown, ChevronUp } from 'lucide-react';
import { checkSpam, type SpamSeverity } from '@/lib/spamCheck';

interface SpamCheckPanelProps {
  subject: string;
  bodyHtml: string;
  bodyPlain?: string;
  label?: string;
}

const RATING_STYLE = {
  good: { text: 'text-emerald-500', bar: 'bg-emerald-500', label: 'Looks clean' },
  fair: { text: 'text-amber-500', bar: 'bg-amber-500', label: 'Some risk' },
  poor: { text: 'text-destructive', bar: 'bg-destructive', label: 'Likely spam' },
};

const SEVERITY_DOT: Record<SpamSeverity, string> = {
  high: 'bg-destructive',
  medium: 'bg-amber-500',
  low: 'bg-muted-foreground/50',
};

/** Live spam-risk score for an email draft, updated as the user types. */
export function SpamCheckPanel({ subject, bodyHtml, bodyPlain = '', label = 'Spam check' }: SpamCheckPanelProps) {
  const report = useMemo(() => checkSpam(subject, bodyHtml, bodyPlain), [subject, bodyHtml, bodyPlain]);
  const [open, setOpen] = useState(true);
  const style = RATING_STYLE[report.rating];
  const Icon = report.rating === 'good' ? ShieldCheck : ShieldAlert;

  if (!subject.trim() && !bodyHtml.trim() && !bodyPlain.trim()) return null;

  return (
    <div className="rounded-xl border border-border/30 bg-muted/20 p-3 space-y-2">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 text-left">
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <Icon className={`h-3.5 w-3.5 ${style.text}`} />
          {label}
        </span>
        <span className="flex items-center gap-2">
          <span className={`text-xs font-black ${style.text}`}>
            {report.score}/10 · {style.label}
          </span>
          {open ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
        </span>
      </button>

      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className={`h-full ${style.bar} transition-all`} style={{ width: `${Math.max(4, report.score * 10)}%` }} />
      </div>

      {open && (
        report.issues.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">No common spam signals found.</p>
        ) : (
          <ul className="space-y-1.5">
            {report.issues.map(issue => (
              <li key={issue.id} className="flex gap-2 text-[11px] leading-snug">
                <span className={`mt-1 h-1.5 w-1.5 rounded-full shrink-0 ${SEVERITY_DOT[issue.severity]}`} />
                <span>
                  <span className="font-semibold text-foreground">{issue.message}</span>{' '}
                  <span className="text-muted-foreground">{issue.fix}</span>
                </span>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
