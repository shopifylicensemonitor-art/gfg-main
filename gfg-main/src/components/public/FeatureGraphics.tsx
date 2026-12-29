import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/** Its turn when the drawing plays (index.css). */
const turn = (i: number, step?: string) => ({ '--i': i, ...(step && { '--step': step }) }) as CSSProperties;

// The app's real defaults: 20 a day, growing evenly to 450 over 21 days (lib/sendPacing.js).
const RAMP = Array.from({ length: 22 }, (_, day) => 20 + Math.round((430 * day) / 21));

/** A new mailbox's daily limit, one bar per day. */
export function RampGraphic() {
  return (
    <div role="img" aria-label="A new mailbox grows from 20 emails on day 1 to 450 emails a day from day 22">
      <div className="flex h-32 items-end gap-0.5 border-b border-border">
        {RAMP.map((n, day) => (
          <span key={n} className="play-up flex-1 rounded-t-sm" style={{ ...turn(day), height: `${(n / 450) * 100}%`, background: 'hsl(var(--chart-sent))' }} />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground">
        <span><span className="font-semibold text-foreground">20</span> on day 1</span>
        <span><span className="font-semibold text-foreground">450</span> a day from day 22</span>
      </div>
    </div>
  );
}

const THREAD = [
  { kind: 'sent', who: 'You', when: 'Mon 9:12', text: 'A quick idea for Harbor Café' },
  { kind: 'sent', who: 'You, follow-up 1', when: 'Thu 9:40', text: 'Did you get a chance to look, Maya?' },
  { kind: 'reply', who: 'Maya', when: 'Thu 11:05', text: 'Yes, tell me more. Are you free Friday?' },
  { kind: 'cancelled', who: 'Follow-up 2', when: 'Tue 9:40', text: 'Cancelled, because Maya replied' },
] as const;

/** The headline's promise, drawn: the line of follow-ups ends where the reply arrives. */
export function ThreadGraphic() {
  return (
    <ol aria-label="Example: a reply cancels the next follow-up" className="text-sm">
      {THREAD.map((m, i) => (
        <li key={m.who} className="play-rise relative pb-5 pl-7 last:pb-0" style={turn(i, '350ms')}>
          {i < THREAD.length - 1 && (
            <span aria-hidden="true" className={cn('play-down absolute -bottom-1 left-[5px] top-1 border-l-2', m.kind === 'reply' ? 'border-dashed border-border' : 'border-[hsl(var(--chart-sent))]')} />
          )}
          <span
            aria-hidden="true"
            className={cn(
              'absolute left-0 top-0.5 h-3 w-3 rounded-full ring-4 ring-card',
              m.kind === 'sent' && 'bg-[hsl(var(--chart-sent))]',
              m.kind === 'reply' && 'bg-success',
              m.kind === 'cancelled' && 'border-2 border-dashed border-muted-foreground bg-card',
            )}
          />
          <p className={cn('flex justify-between gap-3 text-xs text-muted-foreground', m.kind === 'cancelled' && 'line-through')}>
            <span>{m.who}</span>
            <span className="tabular-nums">{m.when}</span>
          </p>
          <p
            className={cn(
              'mt-1',
              m.kind === 'sent' && 'text-foreground',
              m.kind === 'reply' && 'rounded-lg bg-success/15 px-3 py-2.5 font-medium text-foreground',
              m.kind === 'cancelled' && 'text-muted-foreground',
            )}
          >
            {m.text}
          </p>
        </li>
      ))}
    </ol>
  );
}

const REPLIES = [
  { from: 'Maya, Harbor Café', when: '11:05', text: 'Yes, tell me more. Are you free Friday?', unread: true },
  { from: 'Omar, Atlas Gym', when: '10:32', text: 'What would this cost for two gyms?', unread: true },
  { from: 'Iris, Blue Door Books', when: 'Tue', text: 'Not right now. Try me in March.', unread: false },
];

/** Replies from different mailboxes, side by side in one list. */
export function InboxGraphic() {
  return (
    <ul aria-label="Example replies" className="divide-y divide-border rounded-lg border border-border bg-background text-sm">
      {REPLIES.map((r, i) => (
        <li key={r.from} style={turn(i, '150ms')} className="play-rise flex gap-2.5 px-3 py-2.5">
          <span aria-hidden="true" className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', r.unread && 'bg-success')} />
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline justify-between gap-2">
              <span className={cn('truncate', r.unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{r.from}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.when}</span>
            </p>
            <p className="truncate text-xs text-muted-foreground">{r.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
