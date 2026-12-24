import { useEffect, useId, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { dayOf, daysOf, MAX_FOLLOW_UPS, newFollowUp, secondsOf, SHORTEST_WAIT, subjectOf, type CampaignDraft, type FollowUp } from '@/components/campaigns/draft';
import { EmailEditor, type EmailSetting } from '@/components/campaigns/EmailEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToastAction } from '@/components/ui/toast';
import { toast } from '@/hooks/use-toast';
import type { ChangeDraft } from '@/hooks/useCampaignDraft';
import { excerpt, hasText } from '@/lib/emailHtml';
import { cn } from '@/lib/utils';

/** How many days to wait. What you type stays as it is until it's a number of days. */
function Wait({ seconds, onChange, number }: { seconds: number; onChange: (seconds: number) => void; number: number }) {
  const id = useId();
  const days = daysOf(seconds);
  const [typed, setTyped] = useState(String(days));
  useEffect(() => setTyped((now) => (Number(now.replace(',', '.')) === days ? now : String(days))), [days]);
  const type = (text: string) => {
    setTyped(text);
    const n = Number(text.replace(',', '.'));
    if (n >= SHORTEST_WAIT && n <= 365) onChange(secondsOf(n));
  };
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <label htmlFor={id}>Wait</label>
      <Input id={id} inputMode="decimal" className="w-16 text-center" value={typed} onChange={(e) => type(e.target.value)} onBlur={() => setTyped(String(days))} aria-label={`Days to wait before follow-up ${number}`} />
      <span>{days === 1 ? 'day' : 'days'} without a reply</span>
    </div>
  );
}

const Dot = ({ on }: { on: boolean }) => <span aria-hidden="true" className={cn('absolute left-0 top-1.5 h-3 w-3 rounded-full border-2 border-primary', on ? 'bg-primary' : 'bg-background')} />;
const Line = ({ from = 'top-6' }: { from?: string }) => <span aria-hidden="true" className={cn('absolute bottom-0 left-[5px] w-0.5 bg-border', from)} />;

interface FollowUpsProps {
  draft: CampaignDraft;
  onChange: ChangeDraft;
  /** The key of the follow-up that is open. */
  open: string | null;
  onOpen: (key: string | null) => void;
  launched: boolean;
  setting: EmailSetting;
}

/** The emails after the first one, on a line of days. */
export function FollowUps({ draft, onChange, open, onOpen, launched, setting }: FollowUpsProps) {
  const { followUps, versions } = draft;

  const update = (key: string, change: Partial<FollowUp>) => onChange((d) => ({ followUps: d.followUps.map((f) => (f.key === key ? { ...f, ...change } : f)) }));
  const add = () => {
    const added = newFollowUp(followUps.length);
    onChange({ followUps: [...followUps, added] });
    onOpen(added.key);
  };
  const remove = (index: number) => {
    const gone = followUps[index];
    onChange({ followUps: followUps.filter((f) => f !== gone) });
    onOpen(null);
    toast({
      title: `Follow-up ${index + 1} removed`,
      duration: 10_000,
      action: <ToastAction altText="Undo" onClick={() => onChange((d) => ({ followUps: [...d.followUps.slice(0, index), gone, ...d.followUps.slice(index)] }))}>Undo</ToastAction>,
    });
  };

  return (
    <div>
      <p className="text-sm text-muted-foreground">
        For people who don’t answer. Whoever replies or unsubscribes gets no more.
        {launched && ' Emails already waiting keep their date, and people who had the last email don’t get new follow-ups.'}
      </p>

      <ol className="mt-5">
        <li className="relative pb-6 pl-7">
          <Dot on /><Line />
          <p className="text-sm font-medium text-foreground">First email</p>
          <p className="truncate text-xs text-muted-foreground">Day 1: {versions[0].subject || 'no subject yet'}</p>
        </li>

        {followUps.map((f, i) => {
          const isOpen = open === f.key;
          const written = hasText(f.body_html);
          return (
            <li key={f.key}>
              <div className="relative pb-5 pl-7">
                <Line from="top-0" />
                <Wait number={i + 1} seconds={f.delay_seconds} onChange={(delay_seconds) => update(f.key, { delay_seconds })} />
              </div>
              <div className="relative pb-6 pl-7">
                <Dot on={written} /><Line />
                <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : f.key)} className="flex w-full items-start gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">Follow-up {i + 1}</span>
                    <span className="block truncate text-xs text-muted-foreground">Day {dayOf(draft, i)}: {written ? excerpt(f.body_html, 80) : 'not written yet'}</span>
                  </span>
                  <ChevronDown aria-hidden="true" className={cn('mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
                </button>
                {isOpen && (
                  <div className="mt-4 space-y-4">
                    <EmailEditor
                      id={`follow-up-${i + 1}`}
                      title={`Follow-up ${i + 1}`}
                      value={f}
                      onChange={(change) => update(f.key, change)}
                      followUp={i + 1}
                      shownSubject={subjectOf(draft, i)}
                      subjectHint="Left empty, it goes out as a reply in the same conversation."
                      setting={setting}
                    />
                    <Button type="button" variant="ghost" size="sm" className="-ml-3 text-destructive hover:text-destructive" onClick={() => remove(i)}>Remove follow-up {i + 1}</Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {followUps.length < MAX_FOLLOW_UPS
        ? <Button type="button" variant="outline" onClick={add}><Plus /> Add a follow-up</Button>
        : <p className="text-xs text-muted-foreground">{MAX_FOLLOW_UPS} follow-ups is the most a campaign can have.</p>}
    </div>
  );
}
