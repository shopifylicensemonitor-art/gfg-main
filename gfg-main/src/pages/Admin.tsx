import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { PageHeading } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { api, type AdminOverview, type AdminUser } from '@/api';
import { useCurrentUser } from '@/lib/currentUser';
import { useKept } from '@/lib/keepPlace';

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{value}</p>
    </div>
  );
}

function LimitsEditor({ user, onSaved }: { user: AdminUser; onSaved: () => void }) {
  const [m, setM] = useState(user.max_mailboxes ?? '');
  const [c, setC] = useState(user.max_contacts ?? '');
  const [d, setD] = useState(user.max_daily_sends ?? '');
  const toNum = (v: string | number) => (v === '' ? null : Number(v));
  const save = async () => {
    try {
      await api.setUserLimits(user.id, { max_mailboxes: toNum(m), max_contacts: toNum(c), max_daily_sends: toNum(d) });
      toast({ title: `Limits saved for ${user.email}` });
      onSaved();
    } catch (err) {
      toast({ title: 'Could not save limits', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };
  return (
    <div className="grid grid-cols-3 gap-2 pt-3">
      {[['Mailboxes', m, setM, user.limits.mailboxes], ['Contacts', c, setC, user.limits.contacts], ['Sends / day', d, setD, user.limits.dailySends]].map(([label, value, set, current]) => (
        <label key={label as string} className="text-xs font-semibold text-muted-foreground">
          {label as string}
          <Input type="number" min={0} className="mt-1 h-9" value={value as string} placeholder={`Default (${current})`}
            onChange={(e) => (set as (v: string) => void)(e.target.value)} />
        </label>
      ))}
      <div className="col-span-3 flex justify-end">
        <Button size="sm" onClick={save}>Save limits</Button>
      </div>
    </div>
  );
}

export default function Admin() {
  const me = useCurrentUser();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useKept('search', '');
  const [open, setOpen] = useKept<number | null>('open', null);
  const [suspending, setSuspending] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');

  const load = async () => {
    try {
      const [o, u] = await Promise.all([api.getAdminOverview(), api.getAdminUsers()]);
      setOverview(o);
      setUsers(u);
    } catch (err) {
      toast({ title: 'Could not load the admin area', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };
  useEffect(() => { load(); }, []);

  const suspend = async (u: AdminUser) => {
    await api.suspendUser(u.id, reason.trim());
    toast({ title: `${u.email} suspended` });
    load();
  };

  const restore = async (u: AdminUser) => {
    try {
      await api.restoreUser(u.id);
      toast({ title: `${u.email} restored` });
      load();
    } catch (err) {
      toast({ title: 'Could not restore', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  if (me && !me.is_admin) {
    return (
      <AppShell>
        <p className="text-sm text-muted-foreground">This area is for platform admins only.</p>
      </AppShell>
    );
  }

  const shown = users.filter((u) => !query || `${u.email} ${u.name}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <AppShell>
      <SEO title="Admin - Peak Xender" description="Platform accounts and usage." noindex />
      <div className="space-y-6">
        <PageHeading title="Platform admin" description="Accounts, usage and limits. You see usage, not customers' contacts or emails." />

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Stat label="Accounts" value={overview.users} />
            <Stat label="New this week" value={overview.new_this_week} />
            <Stat label="Suspended" value={overview.suspended} />
            <Stat label="Mailboxes" value={overview.mailboxes} />
            <Stat label="Sent today" value={overview.sent_today} />
            <Stat label="Sending now" value={overview.sending_campaigns} />
          </div>
        )}

        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by email or name" className="max-w-sm" aria-label="Search accounts" />

        <ul className="space-y-3">
          {shown.map((u) => (
            <li key={u.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {u.email}
                    {u.role === 'admin' && <span className="ml-2 text-xs font-bold text-primary">Admin</span>}
                    {u.status === 'suspended' && <span className="ml-2 text-xs font-bold text-destructive">Suspended</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {u.mailboxes}/{u.limits.mailboxes} mailboxes · {u.contacts.toLocaleString()}/{u.limits.contacts.toLocaleString()} contacts · {u.sent_today}/{u.limits.dailySends} sent today · {u.campaigns} campaigns
                  </p>
                  {u.status === 'suspended' && u.suspended_reason && <p className="text-xs text-destructive mt-0.5">Reason: {u.suspended_reason}</p>}
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button variant="outline" size="sm" onClick={() => setOpen(open === u.id ? null : u.id)}>Limits</Button>
                  {u.id !== me?.id && (u.status === 'suspended'
                    ? <Button size="sm" onClick={() => restore(u)}>Restore</Button>
                    : <Button variant="destructive" size="sm" onClick={() => { setReason(''); setSuspending(u); }}>Suspend</Button>)}
                </div>
              </div>
              {open === u.id && <LimitsEditor user={u} onSaved={load} />}
            </li>
          ))}
        </ul>
      </div>
      <ConfirmSheet
        open={!!suspending}
        onOpenChange={(o) => { if (!o) setSuspending(null); }}
        title="Suspend this account?"
        message={
          <>
            <p className="break-words">{suspending?.email} is signed out and their sending stops. You can restore them later.</p>
            <label htmlFor="suspend-reason" className="mb-1.5 mt-4 block font-medium text-foreground">Reason <span className="font-normal text-muted-foreground">(optional)</span></label>
            <Input id="suspend-reason" value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby="suspend-reason-hint" />
            <p id="suspend-reason-hint" className="mt-1.5 text-xs">Shown in their history.</p>
          </>
        }
        confirmLabel="Suspend"
        onConfirm={async () => { if (suspending) await suspend(suspending); }}
      />
    </AppShell>
  );
}
