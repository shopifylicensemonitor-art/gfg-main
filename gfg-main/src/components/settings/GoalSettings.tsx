import { useEffect, useId, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { SettingsCard } from '@/components/settings/AccountSettingsForms';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { showError, toast } from '@/hooks/use-toast';
import { useGoals } from '@/hooks/useGoals';
import { playChime, stopChime } from '@/lib/chime';
import { cleanGoals, type Goals, type Tone } from '@/lib/goals';
import { setPreference } from '@/lib/preferences';

const TONES: { value: Tone; label: string }[] = [{ value: 'classic', label: 'Bell' }, { value: 'digital', label: 'Beeps' }, { value: 'melody', label: 'Soft melody' }];
type Typed = Record<'goal' | 'every' | 'before' | 'after' | 'quiet', string> & { exact: boolean; tone: Tone };
const typed = (g: Goals): Typed => ({ goal: g.goal ? String(g.goal) : '', every: g.every ? String(g.every) : '', before: String(g.before), after: String(g.after), quiet: String(g.quiet), exact: g.exact, tone: g.tone });

/** Your daily goal, and the sounds while you work through a list in your own email app. */
export function GoalSettings() {
  const id = useId();
  const goals = useGoals();
  const [form, setForm] = useState(() => typed(goals));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(typed(goals)); }, [goals]);
  useEffect(() => stopChime, []);
  const set = (next: Partial<Typed>) => setForm((now) => ({ ...now, ...next }));
  // An empty box is off, not the usual number.
  const wanted = cleanGoals({ ...form, goal: form.goal || 0, every: form.every || 0, before: form.before || 0, after: form.after || 0 });
  const dirty = JSON.stringify(wanted) !== JSON.stringify(goals);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await setPreference('goal_alarm', wanted);
      toast({ title: 'Saved' });
    } catch (err) {
      showError(err);
    }
    setSaving(false);
  };

  const number = (key: 'goal' | 'every' | 'before' | 'after' | 'quiet', label: string, hint: string, most: number, placeholder?: string) => (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-foreground">{label}</label>
      <Input id={`${id}-${key}`} type="number" inputMode="numeric" min={0} max={most} value={form[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} className="max-w-[12rem]" aria-describedby={`${id}-${key}-hint`} />
      <p id={`${id}-${key}-hint`} className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <SettingsCard title="Goals and alarms" description="For emails you open in your own email app with Quick Send.">
        {number('goal', 'Goal for a day', 'Quick Send stops opening emails when you reach it. Empty is no goal.', 100_000, 'No goal')}
        {number('every', 'Sound every so many emails', 'Empty is no sounds along the way.', 100_000, 'Off')}
        {Number(form.every) > 0 && (
          <>
            <Choice type="checkbox" className="-mx-1 !min-h-11 px-1 py-2 sm:px-1" checked={form.exact} onChange={(e) => set({ exact: e.target.checked })} title="Sound on the number itself" />
            <div className="grid gap-4 sm:grid-cols-2">
              {number('before', 'Also this many before', '0 is off.', 50)}
              {number('after', 'And this many after', '0 is off.', 50)}
            </div>
            {number('quiet', 'Seconds between two sounds', 'At least this long.', 60)}
          </>
        )}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-tone`} className="block text-sm font-medium text-foreground">Sound</label>
          <div className="flex gap-2">
            <Select id={`${id}-tone`} className="max-w-[12rem]" value={form.tone} onChange={(e) => set({ tone: e.target.value as Tone })}>
              {TONES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
            <Button type="button" variant="outline" onClick={() => playChime('alarm', form.tone, true)}><Volume2 /> Try it</Button>
          </div>
        </div>
      </SettingsCard>
      <div className="flex justify-end border-t border-border pt-4">
        <Button type="submit" disabled={saving || !dirty} className="w-full sm:w-auto">{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  );
}
