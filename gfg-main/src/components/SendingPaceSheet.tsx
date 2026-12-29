import { useEffect, useId, useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { api, type Account } from '@/api';
import { useToast } from '@/hooks/use-toast';

interface Props {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}

export function SendingPaceSheet({ account, onClose, onSaved }: Props) {
  const id = useId();
  const { toast } = useToast();
  const [dailyLimit, setDailyLimit] = useState(450);
  const [rampEnabled, setRampEnabled] = useState(true);
  const [rampStart, setRampStart] = useState(20);
  const [rampDays, setRampDays] = useState(21);
  const [minGap, setMinGap] = useState(1);
  const [maxGap, setMaxGap] = useState(3);
  const [restartRamp, setRestartRamp] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!account) return;
    setDailyLimit(account.daily_limit ?? 450);
    setRampEnabled((account.ramp_enabled ?? 1) !== 0);
    setRampStart(account.ramp_start ?? 20);
    setRampDays(account.ramp_days ?? 21);
    setMinGap(Math.round(((account.min_gap_seconds ?? 60) / 60) * 10) / 10);
    setMaxGap(Math.round(((account.max_gap_seconds ?? 180) / 60) * 10) / 10);
    setRestartRamp(false);
  }, [account]);

  const gapError = minGap > maxGap ? 'The first number can’t be bigger than the second.' : '';

  const save = async () => {
    if (!account || gapError) return;
    setSaving(true);
    try {
      const res = await api.updatePacing(account.id, {
        daily_limit: Math.round(dailyLimit),
        ramp_enabled: rampEnabled,
        ramp_start: Math.round(rampStart),
        ramp_days: Math.round(rampDays),
        min_gap_seconds: Math.round(minGap * 60),
        max_gap_seconds: Math.round(maxGap * 60),
        restart_ramp: restartRamp,
      });
      toast({
        title: 'Sending pace saved',
        description: res.ramping
          ? `Today's limit is ${res.today_limit} (ramp day ${res.ramp_day} of ${res.ramp_days}).`
          : `Today's limit is ${res.today_limit}.`,
      });
      onSaved();
      onClose();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Could not save', description: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const label = 'mb-1.5 block text-sm font-medium text-foreground';
  const hint = 'mt-1.5 text-xs text-muted-foreground';
  const box = 'h-5 w-5 shrink-0 accent-primary';
  return (
    <Sheet
      open={!!account}
      onOpenChange={(open) => { if (!open && !saving) onClose(); }}
      title="Sending pace"
      description={account?.email}
      desktop="center"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving || !!gapError}>{saving ? 'Saving…' : 'Save pace'}</Button>
        </>
      }
    >
      <div className="space-y-5 pt-2">
        <div>
          <label htmlFor={`${id}-limit`} className={label}>Most emails a day</label>
          <Input id={`${id}-limit`} type="number" inputMode="numeric" min={1} max={2000} value={dailyLimit} onChange={(e) => setDailyLimit(Number(e.target.value))} aria-describedby={`${id}-limit-hint`} />
          <p id={`${id}-limit-hint`} className={hint}>Free Gmail allows about 500 a day; Google Workspace about 2,000.</p>
        </div>

        <div className="border-t border-border pt-4">
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" checked={rampEnabled} onChange={(e) => setRampEnabled(e.target.checked)} className={box} />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">Start slowly</span>
              <span className="block text-xs text-muted-foreground">Sends a few at first and grows to the full number. Best for a new mailbox.</span>
            </span>
          </label>
          {rampEnabled && (
            <div className="mt-4 space-y-2">
              <div className="grid grid-cols-2 items-end gap-3">
                <div>
                  <label htmlFor={`${id}-start`} className={label}>First day</label>
                  <Input id={`${id}-start`} type="number" inputMode="numeric" min={1} max={2000} value={rampStart} onChange={(e) => setRampStart(Number(e.target.value))} />
                </div>
                <div>
                  <label htmlFor={`${id}-days`} className={label}>Days to full</label>
                  <Input id={`${id}-days`} type="number" inputMode="numeric" min={1} max={90} value={rampDays} onChange={(e) => setRampDays(Number(e.target.value))} />
                </div>
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
                <input type="checkbox" checked={restartRamp} onChange={(e) => setRestartRamp(e.target.checked)} className={box} />
                Start again from today
              </label>
            </div>
          )}
        </div>

        <fieldset className="border-t border-border pt-4">
          <legend className="sr-only">Wait between emails, in minutes</legend>
          <p aria-hidden="true" className={label}>Wait between emails, in minutes</p>
          <div className="grid grid-cols-2 gap-3">
            <Input type="number" inputMode="decimal" min={0} max={60} step={0.5} value={minGap} onChange={(e) => setMinGap(Number(e.target.value))} aria-label="Shortest wait in minutes" />
            <Input type="number" inputMode="decimal" min={0} max={60} step={0.5} value={maxGap} onChange={(e) => setMaxGap(Number(e.target.value))} aria-label="Longest wait in minutes" />
          </div>
          {gapError
            ? <p role="alert" className="mt-1.5 text-xs text-destructive">{gapError}</p>
            : <p className={hint}>A random time between these two, across all campaigns.</p>}
        </fieldset>
      </div>
    </Sheet>
  );
}
