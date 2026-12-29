import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Monitor, Moon, Pipette, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { useTheme } from '@/hooks/useTheme';
import { ALL_APP_ITEMS } from '@/lib/navigation';
import {
  ALWAYS_SHOWN, DASHBOARD_SECTIONS, dashboardLayout, mobileTabs, resetPreference, setPreference, startPage,
  usePreferences, type DashboardSection, type Density, type Preferences, type ThemePref,
} from '@/lib/preferences';
import { COLOURS, isStill, setStill } from '@/lib/look';
import { cn } from '@/lib/utils';
import { SettingsCard } from './AccountSettingsForms';

/** Saves one preference and says so; the screen updates at once. */
async function savePref<K extends keyof Preferences>(key: K, value: Preferences[K]) {
  try {
    await setPreference(key, value);
  } catch (e) {
    toast({ variant: 'destructive', title: 'Not saved', description: e instanceof Error ? e.message : String(e) });
  }
}

async function reset(key: keyof Preferences, what: string) {
  try {
    await resetPreference(key);
    toast({ title: 'Reset', description: `${what}: back to the default.` });
  } catch (e) {
    toast({ variant: 'destructive', title: 'Not reset', description: e instanceof Error ? e.message : String(e) });
  }
}

/** A row of big choice buttons (radio group). */
function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: React.ComponentType<{ className?: string }> }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex h-11 items-center justify-center gap-2 rounded-control border px-4 text-sm font-medium transition-colors sm:h-10',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            {o.icon && <o.icon className="h-4 w-4" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** The main colour: ready-made ones, or your own. */
function Colours({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const own = !COLOURS.some((c) => c.hex === value.toLowerCase());
  const [picking, setPicking] = useState<string | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>();
  // The picker reports every step of a drag; only where it rests is saved.
  const pick = (hex: string) => {
    setPicking(hex);
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => { onChange(hex); setPicking(null); }, 300);
  };
  const ring = 'flex h-9 w-9 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-card';
  return (
    <div role="radiogroup" aria-label="Colour" className="grid grid-cols-5 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-1">
      {COLOURS.map(({ name, hex }) => {
        const on = !own && value.toLowerCase() === hex;
        return (
          <button key={hex} type="button" role="radio" aria-checked={on} onClick={() => onChange(hex)} className="group flex min-h-16 flex-col items-center gap-1 rounded-control text-xs text-muted-foreground focus-visible:outline-none sm:w-[3.75rem]">
            <span className={cn(ring, on && 'ring-2 ring-foreground', 'group-focus-visible:ring-2 group-focus-visible:ring-ring')} style={{ backgroundColor: hex }}>{on && <Check aria-hidden="true" className="h-4 w-4" />}</span>
            <span className={cn(on && 'font-medium text-foreground')}>{name}</span>
          </button>
        );
      })}
      <label className="group relative flex min-h-16 cursor-pointer flex-col items-center gap-1 text-xs text-muted-foreground sm:w-[3.75rem]">
        <span className={cn(ring, own ? 'ring-2 ring-foreground' : 'border border-border !text-foreground', 'group-focus-within:ring-2 group-focus-within:ring-ring')} style={own ? { backgroundColor: picking ?? value } : undefined}><Pipette aria-hidden="true" className="h-4 w-4" /></span>
        <span className={cn(own && 'font-medium text-foreground')}>My own</span>
        <input type="color" aria-label="My own colour" value={picking ?? value} onChange={(e) => pick(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

export function LayoutSettings() {
  const prefs = usePreferences();
  const { choice, setChoice, accent, eyeCare } = useTheme();
  const [moving, setMoving] = useState(() => !isStill());
  const sections = dashboardLayout(prefs.dashboard_sections);
  const hidden = new Set(prefs.hidden_nav || []);
  const tabs = mobileTabs(prefs);
  const [tabDraft, setTabDraft] = useState<string[] | null>(null);
  const tabPick = tabDraft ?? tabs;

  const moveSection = (i: number, dir: -1 | 1) => {
    const next = [...sections];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    savePref('dashboard_sections', next);
  };
  const toggleSection = (id: string, visible: boolean) => {
    savePref('dashboard_sections', sections.map((s): DashboardSection => (s.id === id ? { ...s, visible } : s)));
  };

  const toggleNav = (path: string, show: boolean) => {
    const next = new Set(hidden);
    if (show) next.delete(path); else next.add(path);
    savePref('hidden_nav', [...next]);
  };

  const toggleTab = (path: string) => {
    const cur = tabPick;
    if (cur.includes(path)) setTabDraft(cur.filter((p) => p !== path));
    else if (cur.length < 4) setTabDraft([...cur, path]);
  };
  const saveTabs = async () => {
    if (tabPick.length !== 4) return;
    await savePref('mobile_tabs', tabPick);
    setTabDraft(null);
    toast({ title: 'Saved', description: 'Your phone tabs are updated.' });
  };

  const label = (id: string) => DASHBOARD_SECTIONS.find((s) => s.id === id)!;
  const visiblePages = ALL_APP_ITEMS.filter((i) => !hidden.has(i.path));

  return (
    <div className="space-y-4">
      <SettingsCard title="Theme">
        <Choice<ThemePref>
          label="Theme"
          value={choice}
          onChange={setChoice}
          options={[
            { value: 'dark', label: 'Dark', icon: Moon },
            { value: 'light', label: 'Light', icon: Sun },
            { value: 'system', label: 'Match my device', icon: Monitor },
          ]}
        />
      </SettingsCard>

      <SettingsCard title="Colour" description="For buttons, links and the page background. It gets lighter or darker by itself where words need it.">
        <Colours value={accent} onChange={(hex) => savePref('accent', hex)} />
      </SettingsCard>

      <SettingsCard title="Eye care">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
          <span className="text-sm text-muted-foreground">Warmer, softer colours with less blue, for long or late hours. Works with dark and light.</span>
          <Switch checked={eyeCare} onCheckedChange={(on) => savePref('eye_care', on)} aria-label="Eye care" />
        </label>
      </SettingsCard>

      <SettingsCard title="Moving background">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
          <span className="text-sm text-muted-foreground">The mountains drift slowly. Switch it off on this device if it distracts you or to save battery.</span>
          <Switch checked={moving} onCheckedChange={(on) => { setStill(!on); setMoving(on); }} aria-label="Moving background" />
        </label>
      </SettingsCard>

      <SettingsCard title="Density" description="Compact fits more rows on the screen.">
        <Choice<Density>
          label="Density"
          value={prefs.density === 'compact' ? 'compact' : 'comfortable'}
          onChange={(v) => savePref('density', v)}
          options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]}
        />
      </SettingsCard>

      <SettingsCard title="Start page" description="The page that opens after you sign in.">
        <label htmlFor="start-page" className="sr-only">Start page</label>
        <Select id="start-page" value={startPage(prefs)} onChange={(e) => savePref('start_page', e.target.value)} className="max-w-sm">
          {visiblePages.map((p) => <option key={p.path} value={p.path}>{p.label}</option>)}
        </Select>
      </SettingsCard>

      <SettingsCard title="Home sections" description="Choose what the Dashboard shows, and in what order.">
        <ul className="divide-y divide-border rounded-control border border-border">
          {sections.map((s, i) => {
            const meta = label(s.id);
            return (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-medium', s.visible ? 'text-foreground' : 'text-muted-foreground')}>{meta.label}</p>
                  <p className="truncate text-xs text-muted-foreground">{meta.hint}</p>
                </div>
                <div className="flex items-center">
                  <Button type="button" variant="ghost" size="icon" disabled={i === 0} onClick={() => moveSection(i, -1)} aria-label={`Move ${meta.label} up`}>
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" disabled={i === sections.length - 1} onClick={() => moveSection(i, 1)} aria-label={`Move ${meta.label} down`}>
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </div>
                <Switch checked={s.visible} onCheckedChange={(v) => toggleSection(s.id, v)} aria-label={`Show ${meta.label}`} />
              </li>
            );
          })}
        </ul>
        <Button type="button" variant="outline" size="sm" onClick={() => reset('dashboard_sections', 'Home')}>Reset to default</Button>
      </SettingsCard>

      <SettingsCard title="Menu" description="Hide pages you don't use. They stay reachable from search and from here.">
        <ul className="divide-y divide-border rounded-control border border-border">
          {ALL_APP_ITEMS.map((item) => {
            const locked = ALWAYS_SHOWN.includes(item.path);
            return (
              <li key={item.path} className="flex items-center gap-3 px-3 py-2.5">
                <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{item.label}</span>
                {locked ? (
                  <span className="text-xs text-muted-foreground">Always shown</span>
                ) : (
                  <Switch checked={!hidden.has(item.path)} onCheckedChange={(v) => toggleNav(item.path, v)} aria-label={`Show ${item.label} in the menu`} />
                )}
              </li>
            );
          })}
        </ul>
        {hidden.size > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => reset('hidden_nav', 'The menu')}>Show all pages</Button>
        )}
      </SettingsCard>

      <SettingsCard title="Phone tabs" description="Pick the 4 pages in the bottom bar on your phone. The rest are under More.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {visiblePages.map((item) => {
            const pos = tabPick.indexOf(item.path);
            const on = pos >= 0;
            const full = !on && tabPick.length >= 4;
            return (
              <button
                key={item.path}
                type="button"
                aria-pressed={on}
                disabled={full}
                onClick={() => toggleTab(item.path)}
                className={cn(
                  'flex h-11 items-center gap-2 rounded-control border px-3 text-left text-sm transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                  on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold', on ? 'bg-primary text-primary-foreground' : 'border border-border')}>
                  {on ? pos + 1 : ''}
                </span>
                <span className="truncate">{item.short || item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={!tabDraft || tabPick.length !== 4} onClick={saveTabs}>Save tabs</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { setTabDraft(null); reset('mobile_tabs', 'Phone tabs'); }}>Reset</Button>
          <span className="text-xs text-muted-foreground" aria-live="polite">{tabPick.length} of 4 chosen</span>
        </div>
      </SettingsCard>
    </div>
  );
}
