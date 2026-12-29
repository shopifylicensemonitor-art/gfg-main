import { describe, expect, it } from 'vitest';
import { clock, durationText, paceText, scheduleText } from './schedule';
import { whenText } from './time';

const hours = { start_time: '08:00', end_time: '18:00', send_days: [1, 2, 3, 4, 5], time_zone: 'Africa/Lagos' };

describe('when a campaign sends, in words', () => {
  it('names the hours, days and zone', () => {
    expect(scheduleText(hours)).toBe(`Sends between ${clock('08:00')} and ${clock('18:00')} on weekdays (Lagos time)`);
    expect(scheduleText({ start_time: '00:00', end_time: '23:59', send_days: [1, 2, 3, 4, 5, 6, 7], time_zone: null })).toBe('Sends at any time every day');
    expect(scheduleText({ ...hours, send_days: [5, 1, 3], time_zone: 'America/New_York' })).toMatch(/ on Mon, Wed and Fri \(New York time\)$/);
  });

  it('says how far apart emails go', () => {
    expect(paceText([{ min_gap_seconds: 60, max_gap_seconds: 180 }])).toBe('about 1–3 minutes apart');
    expect(paceText([{ min_gap_seconds: 20, max_gap_seconds: 60 }, { min_gap_seconds: 30, max_gap_seconds: 90 }])).toBe('about 20–90 seconds apart');
    expect(paceText([{ min_gap_seconds: 120, max_gap_seconds: 120 }])).toBe('about 2 minutes apart');
    expect(paceText([{ min_gap_seconds: 0, max_gap_seconds: 0 }])).toBe('with no gap between emails');
    expect(paceText([])).toBe('');
  });

  it('says how long it takes', () => {
    expect(durationText(40, 1)).toBe('about 40 minutes');
    expect(durationText(200, 1)).toBe('about 3 hours');
    expect(durationText(5000, 4)).toBe('about 4 sending days');
  });

  it('says when the next email goes', () => {
    const now = new Date(2026, 5, 10, 14, 0).getTime(); // a Wednesday
    const at = (d: number, h: number, m = 0) => new Date(2026, 5, d, h, m).toISOString();
    expect(whenText(at(10, 14), now)).toBe('now');
    expect(whenText(at(10, 14, 5), now)).toBe('in 5 min');
    expect(whenText(at(10, 18), now)).toBe(`today at ${clock('18:00')}`);
    expect(whenText(at(11, 8), now)).toBe(`tomorrow at ${clock('08:00')}`);
    expect(whenText(at(15, 8), now)).toMatch(/^Mon at /);
    expect(whenText(at(28, 8), now)).toMatch(/28.* at /);
    expect(whenText(null, now)).toBe('');
  });
});
