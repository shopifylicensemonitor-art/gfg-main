import { describe, expect, it } from 'vitest';
import type { CampaignForm } from '@/api';
import { changesOf, dayOf, daysOf, draftFrom, newDraft, newFollowUp, secondsOf, subjectOf, upToDate, withIds } from './draft';

const DAY = 86400;
const form: CampaignForm = {
  id: 7, status: 'draft', editable: true, people: 2, samples: [],
  name: 'October outreach', subject: 'Hello', body_html: '<p>Hi</p>', contact_list: 'Shops', sender_ids: [1, 2],
  start_time: '09:00', end_time: '17:00', time_zone: 'Africa/Lagos', send_days: [1, 3], send_order: 'random',
  content_mode: 'single', content_variations: null,
  steps: [
    { id: 11, step_number: 2, subject: '', body_html: '<p>Bump</p>', delay_seconds: 3 * DAY },
    { id: 12, step_number: 3, subject: 'Last try', body_html: '<p>Bye</p>', delay_seconds: 50_000 },
  ],
};

describe('a campaign in the composer', () => {
  it('saves back exactly what it opened', () => {
    const { id: _id, status: _status, editable: _editable, people: _people, samples: _samples, ...stored } = form;
    expect(changesOf(draftFrom(form))).toEqual(stored);
  });

  it('keeps every version of the first email, and the first one as the main text', () => {
    const versions = [{ subject: 'A', body_html: '<p>a</p>' }, { subject: 'B', body_html: '<p>b</p>' }];
    const saved = changesOf(draftFrom({ ...form, content_mode: 'rotation', content_variations: versions }));
    expect(saved).toMatchObject({ content_mode: 'rotation', content_variations: versions, subject: 'A', body_html: '<p>a</p>' });
  });

  it('brings an older campaign up to date', () => {
    const old = draftFrom({ ...form, time_zone: null, body_html: 'Hi\n\nBye' });
    const now = upToDate(old, { mailboxes: [2, 3], time_zone: 'Europe/London' });
    expect(now).toMatchObject({ sender_ids: [2], time_zone: 'Europe/London', versions: [{ subject: 'Hello', body_html: '<p>Hi</p><p>Bye</p>' }] });
    // None of its mailboxes are left: back to all active ones. A paused one keeps the server's clock.
    expect(upToDate(old, { mailboxes: [9] })).toMatchObject({ sender_ids: null, time_zone: null });
  });

  it('puts new ids with the right follow-ups, even if one was removed while saving', () => {
    const saved = { ...newDraft('UTC'), followUps: [newFollowUp(0), newFollowUp(1), newFollowUp(2)] };
    const meanwhile = { ...saved, followUps: [saved.followUps[2], saved.followUps[0]] };
    expect(withIds(meanwhile, saved, [21, 22, 23]).followUps.map((f) => f.id)).toEqual([23, 21]);
  });

  it('counts days from the first email', () => {
    const draft = draftFrom(form);
    expect([dayOf(draft, 0), dayOf(draft, 1)]).toEqual([4, 4]);
    expect(daysOf(50_000)).toBe(0.6);
    expect(daysOf(60)).toBe(0.1); // never shown as no wait at all
    expect(secondsOf(2.5)).toBe(2.5 * DAY);
  });

  it('replies to the email before it unless a follow-up has its own subject', () => {
    const draft = draftFrom(form);
    expect([subjectOf(draft, -1), subjectOf(draft, 0), subjectOf(draft, 1)]).toEqual(['Hello', 'Re: Hello', 'Last try']);
    const three = { ...draft, followUps: [...draft.followUps, newFollowUp(2), newFollowUp(3)] };
    expect([subjectOf(three, 2), subjectOf(three, 3)]).toEqual(['Re: Last try', 'Re: Last try']);
    expect(subjectOf({ ...newDraft('UTC'), followUps: [newFollowUp(0)] }, 0)).toBe('');
  });
});
