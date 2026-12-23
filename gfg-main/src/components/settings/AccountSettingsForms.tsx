import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type MyAccount } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UsageBar } from '@/components/ui/usage-bar';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/hooks/use-toast';

type Settings = Awaited<ReturnType<typeof api.getSettings>>;

/** Loads /api/auth/settings once for a section; `reload` after saving. */
function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = () => api.getSettings().then(setSettings).catch((e: Error) => setError(e.message));
  useEffect(() => { reload(); }, []);
  return { settings, error, reload };
}

export function SettingsCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SaveRow({ saving, dirty }: { saving: boolean; dirty: boolean }) {
  return (
    <div className="flex justify-end border-t border-border pt-4">
      <Button type="submit" disabled={saving || !dirty} className="w-full sm:w-auto">
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-6" role="status" aria-label="Loading">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

async function save(values: Parameters<typeof api.updateSettings>[0]) {
  try {
    await api.updateSettings(values);
    toast({ title: 'Saved', description: 'Your settings are saved.' });
    return true;
  } catch (e) {
    toast({ variant: 'destructive', title: 'Not saved', description: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** Every IANA time zone the browser knows, or a short list on older browsers. */
function timeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    const list = intl.supportedValuesOf?.('timeZone');
    if (list?.length) return list;
  } catch { /* fall through */ }
  return ['UTC', 'Africa/Lagos', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney'];
}

const selectClass = 'flex h-11 w-full rounded-control border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:text-sm';

/** General: company name and time zone; platform settings for admins. */
export function GeneralSettings() {
  const { settings, error, reload } = useSettings();
  const [company, setCompany] = useState('');
  const [tz, setTz] = useState('');
  const [tracking, setTracking] = useState('');
  const [admins, setAdmins] = useState('');
  const [saving, setSaving] = useState(false);
  const zones = useMemo(timeZones, []);
  const deviceTz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  useEffect(() => {
    if (!settings) return;
    setCompany(settings.COMPANY_NAME || '');
    setTz(settings.TIME_ZONE || '');
    setTracking(settings.TRACKING_BASE_URL || '');
    setAdmins(settings.ADMIN_EMAIL || '');
  }, [settings]);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!settings) return <Loading />;
  const isAdmin = settings.IS_ADMIN === 'true';
  const adminFromEnv = settings.ADMIN_EMAIL_FROM_ENV === 'true';
  const dirty = company !== (settings.COMPANY_NAME || '') || tz !== (settings.TIME_ZONE || '')
    || (isAdmin && (tracking !== (settings.TRACKING_BASE_URL || '') || (!adminFromEnv && admins !== (settings.ADMIN_EMAIL || ''))));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await save({
      COMPANY_NAME: company.trim(),
      TIME_ZONE: tz,
      ...(isAdmin ? { TRACKING_BASE_URL: tracking.trim(), ...(adminFromEnv ? {} : { ADMIN_EMAIL: admins.trim() }) } : {}),
    });
    setSaving(false);
    if (ok) reload();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <SettingsCard title="Your business" description="Shown to people who unsubscribe from your emails.">
        <Field id="company" label="Company name" hint='The unsubscribe page says "Stop receiving emails from …".'>
          <Input id="company" value={company} maxLength={80} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Peak Studio" aria-describedby="company-hint" />
        </Field>
        <Field id="tz" label="Time zone" hint={`Used for sending windows and daily counts. This device is on ${deviceTz}.`}>
          <select id="tz" value={tz} onChange={(e) => setTz(e.target.value)} className={selectClass} aria-describedby="tz-hint">
            <option value="">Server default</option>
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
          </select>
        </Field>
      </SettingsCard>

      {isAdmin && (
        <SettingsCard title="Platform (admins only)" description="These apply to every account on this server.">
          <div className={`rounded-control border p-3 text-sm ${settings.SCHEDULER_ENABLED === 'true' ? 'border-success/30 bg-success/10' : 'border-warning/30 bg-warning/10'}`}>
            {settings.SCHEDULER_ENABLED === 'true'
              ? 'The background sender is on: campaigns send on their own.'
              : 'The background sender is off on this server: campaigns only send while someone is using the app.'}
          </div>
          <Field id="admins" label="Platform admin emails" hint={adminFromEnv ? 'Set by ADMIN_EMAIL on the server; change it there.' : 'Comma-separated. These people can open Platform admin.'}>
            <Input id="admins" value={admins} disabled={adminFromEnv} onChange={(e) => setAdmins(e.target.value)} placeholder="you@example.com" aria-describedby="admins-hint" />
          </Field>
          <Field id="tracking" label="Tracking and unsubscribe address" hint="The public web address of this server, used in unsubscribe and click links.">
            <Input id="tracking" type="url" required value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="https://your-app.example.com" aria-describedby="tracking-hint" />
          </Field>
        </SettingsCard>
      )}
      <SaveRow saving={saving} dirty={dirty} />
    </form>
  );
}

/** Sending: default daily limit for new mailboxes; batch size for admins. */
export function SendingSettings() {
  const { settings, error, reload } = useSettings();
  const [limit, setLimit] = useState('');
  const [batch, setBatch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setLimit(settings.DAILY_LIMIT_DEFAULT || '');
    setBatch(settings.SCHEDULER_BATCH_SIZE || '');
  }, [settings]);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!settings) return <Loading />;
  const isAdmin = settings.IS_ADMIN === 'true';
  const dirty = limit !== (settings.DAILY_LIMIT_DEFAULT || '') || (isAdmin && batch !== (settings.SCHEDULER_BATCH_SIZE || ''));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const ok = await save({ DAILY_LIMIT_DEFAULT: limit, ...(isAdmin ? { SCHEDULER_BATCH_SIZE: batch } : {}) });
    setSaving(false);
    if (ok) reload();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <SettingsCard title="Limits" description="Starting values. Each mailbox's own pace can be changed on the Senders page.">
        <Field id="limit" label="Daily limit for new mailboxes" hint="How many emails a newly connected mailbox may send per day. Gmail allows about 500.">
          <Input id="limit" type="number" inputMode="numeric" min={1} required value={limit} onChange={(e) => setLimit(e.target.value)} className="max-w-[12rem]" aria-describedby="limit-hint" />
        </Field>
        {isAdmin && (
          <Field id="batch" label="Emails per sending round (admins only)" hint="How many emails the background sender handles each minute, across all accounts.">
            <Input id="batch" type="number" inputMode="numeric" min={1} max={100} required value={batch} onChange={(e) => setBatch(e.target.value)} className="max-w-[12rem]" aria-describedby="batch-hint" />
          </Field>
        )}
      </SettingsCard>
      <SaveRow saving={saving} dirty={dirty} />
    </form>
  );
}

/** Plan & usage. */
export function UsageSettings() {
  const [me, setMe] = useState<MyAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.getMyAccount().then(setMe).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!me) return <Loading />;
  return (
    <SettingsCard title="Plan & usage" description="What your account can use. Ask us if you need higher limits.">
      <div className="space-y-4">
        <UsageBar label="Mailboxes" used={me.usage.mailboxes} limit={me.limits.mailboxes} />
        <UsageBar label="Contacts" used={me.usage.contacts} limit={me.limits.contacts} />
        <UsageBar label="Emails sent today" used={me.usage.sentToday} limit={me.limits.dailySends} />
      </div>
      <p className="text-sm text-muted-foreground">
        Your profile, signed-in devices and data download are on <Link to="/account" className="font-medium text-primary underline-offset-4 hover:underline dark:text-accent">Your account</Link>.
      </p>
    </SettingsCard>
  );
}
