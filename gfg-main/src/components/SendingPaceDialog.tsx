import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Gauge } from 'lucide-react';
import { api, type Account } from '@/api';
import { useToast } from '@/hooks/use-toast';

interface Props {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}

const field =
  'w-full bg-muted text-xs sm:text-sm rounded-xl border border-input px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary';

export function SendingPaceDialog({ account, onClose, onSaved }: Props) {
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

  const gapError = minGap > maxGap ? 'The shortest gap cannot be longer than the longest.' : '';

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

  return (
    <Dialog open={!!account} onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-[460px] rounded-2xl p-6">
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="flex items-center gap-2 text-lg font-black">
            <Gauge className="h-5 w-5 text-primary" /> Sending pace
          </DialogTitle>
          <DialogDescription className="text-xs">{account?.email}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold text-muted-foreground">Full daily limit</span>
            <input type="number" min={1} max={2000} value={dailyLimit} onChange={e => setDailyLimit(Number(e.target.value))} className={field} />
            <span className="text-[11px] text-muted-foreground">Free Gmail allows about 500 a day; Google Workspace about 2,000.</span>
          </label>

          <div className="rounded-xl border border-border/50 p-3 space-y-3">
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={rampEnabled} onChange={e => setRampEnabled(e.target.checked)} className="mt-0.5" />
              <span>
                <span className="font-semibold block">Ramp up gradually</span>
                <span className="text-[11px] text-muted-foreground">
                  Start low and grow to the full limit, so a new mailbox isn't flagged for sudden volume. Turn off for a mailbox that already sends a lot.
                </span>
              </span>
            </label>
            {rampEnabled && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold text-muted-foreground">Start at (per day)</span>
                    <input type="number" min={1} max={2000} value={rampStart} onChange={e => setRampStart(Number(e.target.value))} className={field} />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-semibold text-muted-foreground">Reach full limit in (days)</span>
                    <input type="number" min={1} max={90} value={rampDays} onChange={e => setRampDays(Number(e.target.value))} className={field} />
                  </label>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={restartRamp} onChange={e => setRestartRamp(e.target.checked)} />
                  <span>Restart the ramp from today</span>
                </label>
              </>
            )}
          </div>

          <div className="space-y-1">
            <span className="font-semibold text-muted-foreground">Random gap between this mailbox's emails (minutes)</span>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" min={0} max={60} step={0.5} value={minGap} onChange={e => setMinGap(Number(e.target.value))} className={field} aria-label="Shortest gap in minutes" />
              <input type="number" min={0} max={60} step={0.5} value={maxGap} onChange={e => setMaxGap(Number(e.target.value))} className={field} aria-label="Longest gap in minutes" />
            </div>
            <span className="text-[11px] text-muted-foreground">
              {gapError || 'Applies across all campaigns, so steady, human-like sending even when several campaigns share this mailbox.'}
            </span>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !!gapError}>{saving ? 'Saving...' : 'Save pace'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
