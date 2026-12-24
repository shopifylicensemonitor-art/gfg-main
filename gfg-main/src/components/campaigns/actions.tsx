import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Eye, Pause, Pencil, Play, RotateCcw, Send, Trash2 } from 'lucide-react';
import { api, type CampaignStatus, type NextSend } from '@/api';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import type { RowAction } from '@/components/ui/list-row';
import { useAction } from '@/hooks/useAction';
import { count } from '@/lib/format';
import { whenText } from '@/lib/time';

/** What the actions need to know about a campaign. */
export interface CampaignInShort { id: number; name: string; status: CampaignStatus; waiting: number; failed: number }

const IMPORTED = 'Imported people';

/** Imports and Quick Send make a list name of their own; nobody needs to read that. */
export function listLabel(name: string): string {
  if (/^quick-send-\d+$/.test(name)) return 'Quick Send';
  return /^(csv|campaign)-\d+$/.test(name) ? IMPORTED : name;
}

/** "35 people from Shop owners". An import has no list name worth reading. */
export function peopleText(people: number, list: string): string {
  const label = listLabel(list);
  return label === IMPORTED ? count(people, 'imported person', 'imported people') : `${count(people, 'person', 'people')} from ${label}`;
}

const BLOCKED = { paused: 'Waiting: its mailbox is paused', signin: 'Waiting: its mailbox needs you to sign in again', removed: 'Waiting: its mailbox was removed' };

/** What a running campaign does next, or what holds it up. */
export function nextText({ next_send_at, blocked, stuck }: NextSend): { text: string; warn: boolean } | null {
  if (blocked) return { text: BLOCKED[blocked], warn: true };
  if (stuck) return { text: 'Emails are due but aren’t going out', warn: true };
  return next_send_at ? { text: `Next email ${whenText(next_send_at)}`, warn: false } : null;
}

/** Send what a campaign has due right now. Resolves to what happened. */
export async function sendWaiting(id: number): Promise<string> {
  const r = await api.retryProcessing(id);
  if (r.sent) return `${count(r.sent, 'email')} sent`;
  throw new Error(r.send_error || r.processing_error || 'Nothing was ready to go out. It’s tried again automatically.');
}

async function retryFailed({ id, status }: CampaignInShort): Promise<string> {
  const { requeued } = await api.retryAll(id);
  return `${count(requeued, 'email')} back in line${status === 'paused' ? '. They go out when you resume' : ''}`;
}

/**
 * What can be done with a campaign, the same in the list and on its own page:
 * its main button, the "⋯" menu, and the sheet that asks before deleting.
 */
export function useCampaignActions(reload: () => Promise<void>, afterDelete?: () => void) {
  const navigate = useNavigate();
  const { busy, run } = useAction(reload);
  const [deleting, setDeleting] = useState<CampaignInShort | null>(null);

  const pause = (c: CampaignInShort) => run(c.id, async () => { await api.pauseCampaign(c.id); return `${c.name} paused`; });

  const duplicate = (c: CampaignInShort): RowAction => ({ label: 'Duplicate', icon: Copy, onSelect: () => run(c.id, async () => {
    const copy = await api.duplicateCampaign(c.id);
    navigate(`/campaigns/${copy.id}/edit`);
    return `Copied as “${copy.name}”`;
  }) });

  /** Launch, Pause, Resume, or Duplicate once it's finished. */
  const main = (c: CampaignInShort): RowAction => {
    if (c.status === 'draft') return { label: 'Launch', icon: Send, onSelect: () => navigate(`/campaigns/${c.id}/edit?step=review`) };
    if (c.status === 'sending') return { label: 'Pause', icon: Pause, onSelect: () => pause(c) };
    if (c.status === 'paused') return { label: 'Resume', icon: Play, onSelect: () => run(c.id, async () => { await api.resumeCampaign(c.id); return `${c.name} resumed`; }) };
    return duplicate(c);
  };

  const more = (c: CampaignInShort): RowAction[] => [
    ...(c.status === 'draft' || c.status === 'paused' ? [{ label: 'Edit', icon: Pencil, onSelect: () => navigate(`/campaigns/${c.id}/edit`) }] : []),
    ...(c.status === 'sending' ? [{ label: 'Pause and edit', icon: Pencil, onSelect: () => run(c.id, async () => {
      await api.pauseCampaign(c.id);
      navigate(`/campaigns/${c.id}/edit`);
      return `${c.name} paused`;
    }) }] : []),
    { label: 'Preview', icon: Eye, onSelect: () => navigate(`/campaigns/${c.id}?tab=emails`) },
    ...(c.status === 'completed' ? [] : [duplicate(c)]),
    ...(c.status === 'sending' && c.waiting > 0 ? [{ label: 'Send what’s due now', icon: Send, onSelect: () => run(c.id, () => sendWaiting(c.id)) }] : []),
    ...(c.status !== 'draft' && c.failed > 0 ? [{ label: 'Retry failed', icon: RotateCcw, onSelect: () => run(c.id, () => retryFailed(c)) }] : []),
    { label: 'Delete', icon: Trash2, destructive: true, onSelect: () => setDeleting(c) },
  ];

  const sheet = (
    <ConfirmSheet
      open={deleting !== null}
      onOpenChange={(open) => { if (!open) setDeleting(null); }}
      title={`Delete “${deleting?.name ?? ''}”?`}
      message={deleting?.status === 'draft'
        ? 'The draft and its emails are gone for good.'
        : `Its emails, people and numbers are gone for good${deleting?.waiting ? `, and ${count(deleting.waiting, 'waiting email')} won’t go out` : ''}.${deleting?.status === 'sending' ? ' Pause it instead if you may need it again.' : ''}`}
      confirmLabel="Delete campaign"
      onConfirm={async () => {
        if (!deleting) return;
        await api.deleteCampaign(deleting.id);
        await (afterDelete ? afterDelete() : reload());
      }}
    />
  );

  return { busy, run, main, more, retryFailed: (c: CampaignInShort) => run(c.id, () => retryFailed(c)), sheet };
}
