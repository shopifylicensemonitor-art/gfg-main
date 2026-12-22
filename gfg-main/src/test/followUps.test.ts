import { describe, it, expect } from 'vitest';
import { draftsToSteps, stepsToDrafts } from '@/lib/followUps';

describe('follow-up steps', () => {
  it('numbers follow-ups from step 2 and converts days to seconds', () => {
    const steps = draftsToSteps([
      { subject: '', body_html: '<p>Bump</p>', wait_days: 3 },
      { subject: 'Last try', body_html: '<p>Closing the loop</p>', wait_days: 0.5 },
    ]);
    expect(steps.map(s => s.step_number)).toEqual([2, 3]);
    expect(steps[0].delay_seconds).toBe(3 * 86400);
    expect(steps[1].delay_seconds).toBe(43200);
    expect(steps[1].subject).toBe('Last try');
  });

  it('drops empty follow-ups and keeps at least one hour of wait', () => {
    const steps = draftsToSteps([
      { subject: 'x', body_html: '   ', wait_days: 2 },
      { subject: '', body_html: 'ok', wait_days: 0 },
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0].step_number).toBe(2);
    expect(steps[0].delay_seconds).toBeGreaterThanOrEqual(3600);
  });

  it('round-trips server steps into drafts, skipping step 1', () => {
    const drafts = stepsToDrafts([
      { step_number: 3, subject: 'B', body_html: 'b', body_plain: '', delay_seconds: 4 * 86400 },
      { step_number: 1, subject: 'main', body_html: 'm', body_plain: '', delay_seconds: 0 },
      { step_number: 2, subject: '', body_html: 'a', body_plain: '', delay_seconds: 3 * 86400 },
    ]);
    expect(drafts).toEqual([
      { subject: '', body_html: 'a', wait_days: 3 },
      { subject: 'B', body_html: 'b', wait_days: 4 },
    ]);
  });
});
