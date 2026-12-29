import { useId, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Account } from '@/api';
import type { CampaignDraft } from '@/components/campaigns/draft';
import { Choice } from '@/components/ui/choice';
import { Input } from '@/components/ui/input';
import { ListGroup } from '@/components/ui/list-row';
import { Select } from '@/components/ui/select';
import type { ChangeDraft } from '@/hooks/useCampaignDraft';
import { count } from '@/lib/format';
import { DAY_NAMES, paceText, scheduleText, timeZones } from '@/lib/schedule';
import { cn } from '@/lib/utils';

const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** When it sends: hours, days, time zone, and in which order people get it. */
export function Schedule({ draft, onChange, mailboxes, launched }: { draft: CampaignDraft; onChange: ChangeDraft; mailboxes: Account[]; launched: boolean }) {
  const id = useId();
  const zones = useMemo(timeZones, []);
  const { start_time, end_time, send_days, time_zone, send_order } = draft;
  const pace = paceText(mailboxes);
  const turn = (day: number) => onChange({ send_days: send_days.includes(day) ? send_days.filter((d) => d !== day) : [...send_days, day].sort((a, b) => a - b) });

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-foreground">
        <p>{scheduleText(draft)}.</p>
        {pace && (
          <p className="mt-1 text-muted-foreground">
            {mailboxes.length > 1 ? `${count(mailboxes.length, 'mailbox', 'mailboxes')} send side by side, each ${pace}. ` : `Emails go out ${pace}. `}
            <Link to="/accounts" className="font-medium text-foreground underline underline-offset-2">Change the pace</Link>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <div>
          <label htmlFor={`${id}-from`} className="text-sm font-medium text-foreground">From</label>
          <Input id={`${id}-from`} type="time" className="mt-1.5" value={start_time} onChange={(e) => { if (e.target.value) onChange({ start_time: e.target.value }); }} />
        </div>
        <div>
          <label htmlFor={`${id}-to`} className="text-sm font-medium text-foreground">Until</label>
          <Input id={`${id}-to`} type="time" className="mt-1.5" value={end_time} onChange={(e) => { if (e.target.value) onChange({ end_time: e.target.value }); }} />
        </div>
      </div>

      <div>
        <p id={`${id}-days`} className="text-sm font-medium text-foreground">Days</p>
        <div role="group" aria-labelledby={`${id}-days`} className="mt-1.5 grid grid-cols-7 gap-1.5 sm:max-w-md">
          {DAY_NAMES.map((name, i) => {
            const on = send_days.includes(i + 1);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                aria-label={FULL_DAYS[i]}
                disabled={on && send_days.length === 1} // it needs one day
                onClick={() => turn(i + 1)}
                className={cn(
                  'h-11 !min-w-0 rounded-control border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm',
                  on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-zone`} className="text-sm font-medium text-foreground">Time zone</label>
        <Select id={`${id}-zone`} className="mt-1.5 sm:max-w-sm" value={time_zone ?? ''} onChange={(e) => onChange({ time_zone: e.target.value || null })}>
          {!time_zone && <option value="">The server’s clock</option>}
          {time_zone && !zones.includes(time_zone) && <option value={time_zone}>{time_zone}</option>}
          {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
        </Select>
        <p className="mt-1.5 text-xs text-muted-foreground">Pick where your readers are, so it reaches them in the daytime.</p>
      </div>

      {!launched && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-foreground">Order</legend>
          <ListGroup>
            <Choice name={`${id}-order`} checked={send_order === 'series'} onChange={() => onChange({ send_order: 'series' })} title="As in the list" />
            <Choice name={`${id}-order`} checked={send_order === 'random'} onChange={() => onChange({ send_order: 'random' })} title="Random" detail="Mixes people up, so several at one company don’t get it in a row" />
          </ListGroup>
        </fieldset>
      )}
    </div>
  );
}
