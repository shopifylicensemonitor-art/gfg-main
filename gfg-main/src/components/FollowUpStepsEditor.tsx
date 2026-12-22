import { Plus, Trash2, Clock, CornerDownRight } from 'lucide-react';
import type { FollowUpDraft } from '@/lib/followUps';

interface Props {
  value: FollowUpDraft[];
  onChange: (next: FollowUpDraft[]) => void;
  /** Smaller fields for the edit dialog. */
  compact?: boolean;
}

const MAX_FOLLOW_UPS = 5;

export function FollowUpStepsEditor({ value, onChange, compact = false }: Props) {
  const update = (idx: number, patch: Partial<FollowUpDraft>) =>
    onChange(value.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  const remove = (idx: number) => onChange(value.filter((_, i) => i !== idx));
  const add = () =>
    onChange([...value, { subject: '', body_html: '', wait_days: value.length === 0 ? 3 : 4 }]);

  const fieldClass = `w-full bg-muted rounded-xl border border-input focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary ${
    compact ? 'p-2.5 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
  }`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
            Automatic follow-ups
          </label>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Sent in the same thread, from the same mailbox. They stop for anyone who replies or unsubscribes.
          </p>
        </div>
        {value.length < MAX_FOLLOW_UPS && (
          <button
            type="button"
            onClick={add}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-border/60 px-3 py-1.5 text-xs font-semibold hover:bg-muted/60"
          >
            <Plus className="w-3.5 h-3.5" /> Add follow-up
          </button>
        )}
      </div>

      {value.length === 0 && (
        <p className="text-[11px] text-muted-foreground italic">No follow-ups: only the first email is sent.</p>
      )}

      {value.map((d, idx) => (
        <div key={idx} className="rounded-xl border border-border/50 p-3 space-y-2 bg-muted/20">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
              <CornerDownRight className="w-3.5 h-3.5 text-primary" /> Follow-up {idx + 1}
            </span>
            <button
              type="button"
              onClick={() => remove(idx)}
              aria-label={`Remove follow-up ${idx + 1}`}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="w-3.5 h-3.5" /> Wait
            <input
              type="number"
              min={0.1}
              step={0.5}
              value={d.wait_days}
              onChange={e => update(idx, { wait_days: Number(e.target.value) })}
              className="w-20 bg-muted rounded-lg border border-input px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              aria-label={`Days to wait before follow-up ${idx + 1}`}
            />
            days after the {idx === 0 ? 'first email' : `previous follow-up`}, within the sending hours
          </label>

          <input
            type="text"
            value={d.subject}
            onChange={e => update(idx, { subject: e.target.value })}
            placeholder='Subject (leave empty to reply in the same thread: "Re: ...")'
            className={fieldClass}
          />
          <textarea
            rows={compact ? 3 : 4}
            value={d.body_html}
            onChange={e => update(idx, { body_html: e.target.value })}
            placeholder="Hi {{first_name}}, just following up on my last email..."
            className={fieldClass}
          />
          {!d.body_html.trim() && (
            <p className="text-[11px] text-amber-500">Empty follow-ups are not saved.</p>
          )}
        </div>
      ))}
    </div>
  );
}
