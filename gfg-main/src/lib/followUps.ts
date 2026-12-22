import type { CampaignStep } from '@/api';

/** One follow-up as edited in the form; the wait is in days. */
export interface FollowUpDraft {
  subject: string;
  body_html: string;
  wait_days: number;
}

const SECONDS_PER_DAY = 86400;

/** Follow-ups (steps 2, 3, ...) as the server stores them. */
export function draftsToSteps(drafts: FollowUpDraft[]): CampaignStep[] {
  return drafts
    .filter(d => d.body_html.trim())
    .map((d, i) => ({
      step_number: i + 2,
      subject: d.subject.trim(),
      body_html: d.body_html,
      body_plain: '',
      delay_seconds: Math.max(3600, Math.round((Number(d.wait_days) || 1) * SECONDS_PER_DAY)),
    }));
}

/** Server steps back into form drafts (step 1 is the main email, so it is skipped). */
export function stepsToDrafts(steps: CampaignStep[] | undefined): FollowUpDraft[] {
  return (steps || [])
    .filter(s => s.step_number > 1)
    .sort((a, b) => a.step_number - b.step_number)
    .map(s => ({
      subject: s.subject || '',
      body_html: s.body_html || '',
      wait_days: Math.round(((s.delay_seconds || SECONDS_PER_DAY) / SECONDS_PER_DAY) * 10) / 10,
    }));
}
