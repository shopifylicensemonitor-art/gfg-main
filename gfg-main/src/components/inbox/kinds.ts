import type { ReplyKind } from '@/api';

export const KINDS: { value: ReplyKind; chip: string; label: string; status: string }[] = [
  { value: 'hot_lead', chip: 'Interested', label: 'Interested', status: 'replied' },
  { value: 'question', chip: 'Questions', label: 'Question', status: 'pending' },
  { value: 'unsubscribe', chip: 'Not interested', label: 'Not interested', status: 'unsubscribed' },
  { value: 'out_of_office', chip: 'Out of office', label: 'Out of office', status: 'unchecked' },
];

/** What a list calls someone: their name if you know it, else their address. */
export const senderName = (m: { sender_email: string; contact_fields?: Record<string, string> }) => {
  const f = m.contact_fields ?? {};
  return [f.first_name || f.name, f.last_name].filter(Boolean).join(' ') || m.sender_email;
};
