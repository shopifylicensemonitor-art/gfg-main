import { describe, expect, it } from 'vitest';
import type { DashboardCampaign, DashboardData, DashboardSender } from '@/api';
import { attentionItems } from './attention';
import { axisTicks } from './chartMath';
import { timeAgo } from '@/lib/time';

const sender = (over: Partial<DashboardSender> = {}): DashboardSender => ({
  id: 1, email: 'ada@brightlane.example', display_name: '', type: 'oauth', status: 'active', daily_sent: 0, daily_limit: 450,
  today_limit: 20, ramp_day: 1, ramp_days: 21, next_send_at: null, waiting: 0, problem: null, ...over,
});
const campaign = (over: Partial<DashboardCampaign> = {}): DashboardCampaign => ({
  id: 7, name: 'Spring', status: 'sending', total_contacts: 10, sent: 2, waiting: 8, failed: 0, replied: 0, reached: 2, followups_waiting: 0, stuck: false, ...over,
});
const data = (over: Partial<DashboardData> = {}): DashboardData => ({
  stats: { pending: 0, unread_replies: 0, room_today: 20, opens: 0, clicks: 0 },
  time_zone: 'UTC',
  daily: [{ date: '2026-05-09', sent: 3, failed: 2 }, { date: '2026-05-10', sent: 1, failed: 0 }],
  last_failure: null, senders: [sender()], progress: [campaign()], latest: [], auto_paused: null,
  setup: { mailbox: true, contacts: true, campaign: true }, ...over,
});

describe('needs attention', () => {
  it('is empty when all is well, even if emails failed yesterday', () => {
    expect(attentionItems(data())).toEqual([]);
  });

  it('gives each mailbox problem its own fix', () => {
    const items = attentionItems(data({
      senders: [
        sender({ id: 1, email: 'a@x.example', problem: 'signin' }),
        sender({ id: 2, email: 'b@x.example', type: 'smtp', problem: 'signin' }),
        sender({ id: 3, email: 'c@x.example', problem: 'connection' }),
        sender({ id: 4, email: 'd@x.example', problem: 'limit' }),
      ],
    }));
    expect(items.map((i) => [i.title, i.fix.label])).toEqual([
      ['a@x.example is disconnected', 'Reconnect'],
      ['b@x.example can’t sign in', 'Update password'],
      ['c@x.example can’t reach its mail server', 'Check settings'],
      ['d@x.example hit its provider’s sending limit', 'Change limit'],
    ]);
  });

  it('says how many emails wait for a paused mailbox, and offers to resume it', () => {
    const [waiting] = attentionItems(data({ senders: [sender({ id: 5, status: 'paused', waiting: 1, problem: 'signin' })] }));
    expect(waiting.detail).toBe('1 email will go out when you resume it.');
    expect(waiting.tone).toBe('warn');
    expect(waiting.fix).toEqual({ label: 'Resume', resumeMailbox: 5 });
    const [idle] = attentionItems(data({ senders: [sender({ status: 'paused' })] }));
    expect(idle.detail).toBe('Nothing is sent from it until you resume it.');
  });

  it('puts the worst first and explains failures', () => {
    const items = attentionItems(data({
      senders: [sender({ problem: 'limit' })],
      progress: [campaign({ stuck: true })],
      daily: [{ date: '2026-05-10', sent: 0, failed: 1 }],
      last_failure: 'The mailbox was removed',
    }));
    expect(items.map((i) => i.id)).toEqual(['stuck-7', 'failed', 'mailbox-1']);
    expect(items[0].fix).toEqual({ label: 'Try now', retryCampaign: 7 });
    expect(items[1].title).toBe('1 email failed today');
    expect(items[1].detail).toBe('Latest: The mailbox was removed');
  });

  it('mentions an automatic pause only while something is still paused', () => {
    const auto_paused = { detail: '25 of 40 emails failed in the last hour; campaigns paused', at: null };
    expect(attentionItems(data({ auto_paused }))).toEqual([]);
    const [item] = attentionItems(data({ auto_paused, progress: [campaign({ status: 'paused' })] }));
    expect(item.detail).toBe('25 of 40 emails failed in the last hour. Check why before you resume them.');
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-05-10T12:00:00Z');
  it('reads naturally', () => {
    expect(timeAgo('2026-05-10T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-05-10T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-05-10T09:00:00Z', now)).toBe('3 hr ago');
    expect(timeAgo('2026-05-08T12:00:00Z', now)).toMatch(/8/);
    expect(timeAgo(null, now)).toBe('');
    expect(timeAgo('nonsense', now)).toBe('');
  });
});

describe('axisTicks', () => {
  it('uses round whole-number steps that cover the highest day', () => {
    expect(axisTicks(1)).toEqual([0, 1]);
    expect(axisTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(450)).toEqual([0, 200, 400, 600]);
    expect(axisTicks(0)).toEqual([0, 1]);
  });
});
