import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { PageHeading } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { api, type AccountEvent, type MyAccount, type SignedInDevice } from '@/api';
import { loadCurrentUser } from '@/lib/currentUser';
import { navigateToRoute } from '@/lib/router';
import { Download, Laptop, LogOut, Smartphone, Trash2 } from 'lucide-react';

const EVENT_LABELS: Record<string, string> = {
  'account.created': 'Account created',
  signin: 'Signed in',
  'session.revoked': 'Signed out a device',
  'session.revoked_all': 'Signed out other devices',
  'mailbox.connected': 'Mailbox connected',
  'mailbox.reconnected': 'Mailbox reconnected',
  'mailbox.removed': 'Mailbox removed',
  'campaign.created': 'Campaign created',
  'campaign.launched': 'Campaign launched',
  'campaign.deleted': 'Campaign deleted',
  'settings.changed': 'Settings changed',
  'sending.auto_paused': 'Sending paused automatically',
  'data.exported': 'Data exported',
  'limits.changed': 'Limits changed by an admin',
  'account.suspended': 'Account suspended',
  'account.restored': 'Account restored',
};

function when(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function deviceName(agent: string) {
  const a = agent || '';
  const browser = /Edg\//.test(a) ? 'Edge' : /Chrome\//.test(a) ? 'Chrome' : /Firefox\//.test(a) ? 'Firefox' : /Safari\//.test(a) ? 'Safari' : 'Browser';
  const os = /Android/.test(a) ? 'Android' : /iPhone|iPad/.test(a) ? 'iOS' : /Windows/.test(a) ? 'Windows' : /Mac OS/.test(a) ? 'macOS' : /Linux/.test(a) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-muted-foreground tabular-nums">{used.toLocaleString()} / {limit.toLocaleString()}</span>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-4">
      <div>
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export default function Account() {
  const [me, setMe] = useState<MyAccount | null>(null);
  const [devices, setDevices] = useState<SignedInDevice[]>([]);
  const [events, setEvents] = useState<AccountEvent[]>([]);
  const [name, setName] = useState('');
  const [picture, setPicture] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    try {
      const [m, d, e] = await Promise.all([api.getMyAccount(), api.getMySessions(), api.getMyEvents(30)]);
      setMe(m);
      setName(m.name || '');
      setPicture(m.picture || '');
      setDevices(d);
      setEvents(e);
    } catch (err) {
      toast({ title: 'Could not load your account', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  useEffect(() => { load(); }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateProfile(name, picture);
      await loadCurrentUser(true);
      toast({ title: 'Profile saved' });
      load();
    } catch (err) {
      toast({ title: 'Could not save', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const signOutDevice = async (sid: string) => {
    try {
      await api.revokeMySession(sid);
      setDevices((list) => list.filter((d) => d.id !== sid));
      toast({ title: 'Device signed out' });
    } catch (err) {
      toast({ title: 'Could not sign out that device', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  const signOutOthers = async () => {
    try {
      const r = await api.revokeOtherSessions();
      toast({ title: r.revoked ? `Signed out ${r.revoked} other device${r.revoked === 1 ? '' : 's'}` : 'No other devices were signed in' });
      load();
    } catch (err) {
      toast({ title: 'Could not sign out other devices', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  const exportData = async () => {
    try {
      const data = await api.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `peak-xender-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({ title: 'Export failed', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await api.deleteMyAccount(confirmEmail);
      localStorage.removeItem('auth_token');
      navigateToRoute('/', { replace: true });
    } catch (err) {
      toast({ title: 'Account not deleted', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
      setDeleting(false);
    }
  };

  const emailMatches = !!me && confirmEmail.trim().toLowerCase() === me.email.toLowerCase();

  return (
    <AppShell>
      <SEO title="Your account - Peak Xender" description="Profile, usage, signed-in devices and your data." noindex />
      <div className="space-y-6 max-w-3xl">
        <PageHeading title="Your account" description="Profile, plan and usage, signed-in devices and your data." />

        <Section title="Profile">
          <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="h-16 w-16 rounded-full overflow-hidden ring-1 ring-border bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground">
              {picture ? <img src={picture} alt="" className="h-full w-full object-cover" /> : (name || '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-muted-foreground">
                Name
                <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                Photo link (https://)
                <Input className="mt-1" type="url" value={picture} onChange={(e) => setPicture(e.target.value)} placeholder="https://…" />
              </label>
              <p className="text-xs text-muted-foreground">Email: <span className="text-foreground">{me?.email}</span> (from your Google account)</p>
              <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
            </div>
          </form>
        </Section>

        <Section title="Plan & usage" description="What your account can use. Ask us if you need higher limits.">
          {me ? (
            <div className="space-y-4">
              <UsageBar label="Mailboxes" used={me.usage.mailboxes} limit={me.limits.mailboxes} />
              <UsageBar label="Contacts" used={me.usage.contacts} limit={me.limits.contacts} />
              <UsageBar label="Emails sent today" used={me.usage.sentToday} limit={me.limits.dailySends} />
            </div>
          ) : <p className="text-xs text-muted-foreground">Loading…</p>}
        </Section>

        <Section title="Signed-in devices" description="Sign out anything you don't recognise.">
          <ul className="divide-y divide-border">
            {devices.map((d) => {
              const Icon = /Android|iPhone|iPad|Mobile/.test(d.user_agent) ? Smartphone : Laptop;
              return (
                <li key={d.id} className="flex items-center gap-3 py-3">
                  <Icon className="h-5 w-5 text-muted-foreground shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">
                      {deviceName(d.user_agent)} {d.current && <span className="ml-1 text-[11px] font-semibold text-emerald-600">This device</span>}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">Last active {when(d.last_seen_at || d.created_at)}{d.ip_address ? ` · ${d.ip_address}` : ''}</p>
                  </div>
                  {!d.current && (
                    <Button variant="outline" size="sm" onClick={() => signOutDevice(d.id)}>Sign out</Button>
                  )}
                </li>
              );
            })}
          </ul>
          {devices.length > 1 && (
            <Button variant="outline" onClick={signOutOthers} className="gap-2"><LogOut className="h-4 w-4" />Sign out all other devices</Button>
          )}
        </Section>

        <Section title="Recent activity">
          {events.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet.</p> : (
            <ul className="space-y-2">
              {events.map((e) => (
                <li key={e.id} className="flex flex-col sm:flex-row sm:items-baseline sm:gap-3 text-xs">
                  <span className="text-muted-foreground tabular-nums shrink-0 sm:w-40">{when(e.created_at)}</span>
                  <span className="text-foreground">
                    {EVENT_LABELS[e.type] || e.type}
                    {e.detail && e.type !== 'signin' ? <span className="text-muted-foreground"> — {e.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Your data" description="Download everything in your account, or delete it.">
          <Button variant="outline" onClick={exportData} className="gap-2"><Download className="h-4 w-4" />Download my data (JSON)</Button>
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-3">
            <p className="text-sm font-semibold text-rose-600">Delete account</p>
            <p className="text-xs text-muted-foreground">
              This permanently deletes your mailboxes, contacts, campaigns, templates, inbox and history. It can't be undone.
              Type <span className="font-semibold text-foreground">{me?.email}</span> to confirm.
            </p>
            <Input value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} placeholder="your@email.com" aria-label="Type your email to confirm" />
            <Button variant="destructive" disabled={!emailMatches || deleting} onClick={deleteAccount} className="gap-2">
              <Trash2 className="h-4 w-4" />{deleting ? 'Deleting…' : 'Delete my account'}
            </Button>
          </div>
        </Section>
      </div>
    </AppShell>
  );
}
