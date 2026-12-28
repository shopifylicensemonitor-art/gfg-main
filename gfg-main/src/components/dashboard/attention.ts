import type { DashboardData, DashboardSender } from '@/api';

/** The one thing that fixes it: open a page, resume a mailbox, or send what's due now. */
export type Fix =
  | { label: string; to: string }
  | { label: string; resumeMailbox: number }
  | { label: string; retryCampaign: number };

export interface AttentionItem {
  id: string;
  kind: 'mailbox' | 'paused' | 'stuck' | 'failed';
  tone: 'bad' | 'warn';
  title: string;
  detail: string;
  fix: Fix;
}

const emails = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'email' : 'emails'}`;

function mailboxItem(s: DashboardSender): AttentionItem | null {
  const item = (tone: AttentionItem['tone'], title: string, detail: string, fix: Fix, kind: AttentionItem['kind'] = 'mailbox'): AttentionItem =>
    ({ id: `mailbox-${s.id}`, kind, tone, title, detail, fix });

  if (s.status === 'paused') {
    return item(
      'warn',
      `${s.email} is paused`,
      s.waiting ? `${emails(s.waiting)} will go out when you resume it.` : 'Nothing is sent from it until you resume it.',
      { label: 'Resume', resumeMailbox: s.id },
      'paused',
    );
  }
  switch (s.problem) {
    case 'signin':
      return s.type === 'smtp'
        ? item('bad', `${s.email} can’t sign in`, 'Its mail server refused the password. Enter it again.', { label: 'Update password', to: '/accounts' })
        : item('bad', `${s.email} is disconnected`, s.waiting ? `Google no longer lets Peak Xender send from it. ${emails(s.waiting)} will go out once you reconnect it.` : 'Google no longer lets Peak Xender send from it.', { label: 'Reconnect', to: '/accounts' });
    case 'alias':
      return item('warn', `${s.email} can’t send from ${s.send_as || 'the address you chose'}`, 'That address is gone from Gmail, so emails go out from the mailbox itself. Add it in Gmail again or choose another.', { label: 'Choose address', to: '/accounts' });
    case 'connection':
      return item('bad', `${s.email} can’t reach its mail server`, 'Check the server address and port.', { label: 'Check settings', to: '/accounts' });
    case 'limit':
      return item('warn', `${s.email} hit its provider’s sending limit`, 'Lower its daily limit so this doesn’t keep happening.', { label: 'Change limit', to: '/accounts' });
    default:
      return null;
  }
}

/** Everything that's wrong right now, worst first. Empty when all is well. */
export function attentionItems(d: DashboardData): AttentionItem[] {
  const out: AttentionItem[] = [];

  if (d.auto_paused && d.progress.some((c) => c.status === 'paused')) {
    out.push({
      id: 'auto-paused',
      kind: 'paused',
      tone: 'bad',
      title: 'Your campaigns were paused automatically',
      detail: `${d.auto_paused.detail.split(';')[0]}. Check why before you resume them.`,
      fix: { label: 'See why', to: '/logs' },
    });
  }

  for (const s of d.senders) {
    const item = mailboxItem(s);
    if (item) out.push(item);
  }

  for (const c of d.progress) {
    if (!c.stuck) continue;
    out.push({
      id: `stuck-${c.id}`,
      kind: 'stuck',
      tone: 'bad',
      title: `${c.name} has stopped sending`,
      detail: 'An email has been due for over 30 minutes and nothing went out.',
      fix: { label: 'Try now', retryCampaign: c.id },
    });
  }

  const failed = d.daily[d.daily.length - 1]?.failed ?? 0;
  if (failed > 0) {
    out.push({
      id: 'failed',
      kind: 'failed',
      tone: 'bad',
      title: `${emails(failed)} failed today`,
      detail: d.last_failure ? `Latest: ${d.last_failure}` : 'Open the log to see why.',
      fix: { label: 'See why', to: '/logs' },
    });
  }

  // Worst first; the order above decides ties.
  return [...out.filter((i) => i.tone === 'bad'), ...out.filter((i) => i.tone === 'warn')];
}
