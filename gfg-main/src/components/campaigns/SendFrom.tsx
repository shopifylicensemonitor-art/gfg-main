import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import type { Account } from '@/api';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup } from '@/components/ui/list-row';

function mailboxDetail(a: Account): string {
  if (a.status !== 'active') return 'Paused. Resume it under Sender Accounts to use it';
  return a.today_limit != null ? `${a.daily_sent.toLocaleString()} of ${a.today_limit.toLocaleString()} sent today` : '';
}

interface SendFromProps {
  accounts: Account[];
  /** null is every active mailbox. */
  picked: number[] | null;
  onChange: (picked: number[] | null) => void;
}

/** Which mailboxes the emails go out from. */
export function SendFrom({ accounts, picked, onChange }: SendFromProps) {
  const active = accounts.filter((a) => a.status === 'active');
  const toggle = (id: number) => onChange(picked!.includes(id) ? picked!.filter((p) => p !== id) : [...picked!, id]);

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-foreground">Send from</legend>
      {accounts.length === 0 && (
        <EmptyState icon={Mail} title="No mailbox connected" description="Emails go out from your own mailboxes." action={<Button asChild variant="outline"><Link to="/accounts">Connect a mailbox</Link></Button>} />
      )}
      {accounts.length === 1 && (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground">
          <span className="break-all">{accounts[0].email}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{mailboxDetail(accounts[0])}</span>
        </p>
      )}
      {accounts.length > 1 && (
        <ListGroup>
          <Choice name="senders" checked={!picked} onChange={() => onChange(null)} title="Every active mailbox" detail={active.length > 1 ? `${active.length} mailboxes that take turns` : active[0]?.email ?? 'None is active right now'} />
          <Choice name="senders" checked={Boolean(picked)} onChange={() => onChange((active.length > 0 ? active : accounts).map((a) => a.id))} title="Only the ones I choose" />
          {picked && accounts.map((a) => (
            <Choice
              key={a.id}
              type="checkbox"
              className="pl-10 sm:pl-12"
              checked={picked.includes(a.id)}
              // There's always at least one.
              disabled={picked.includes(a.id) ? picked.length === 1 : a.status !== 'active'}
              onChange={() => toggle(a.id)}
              title={a.email}
              detail={mailboxDetail(a)}
            />
          ))}
        </ListGroup>
      )}
    </fieldset>
  );
}
