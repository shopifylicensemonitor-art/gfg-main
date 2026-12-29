/**
 * draft.ts — a campaign as the composer edits it, and as the server stores it.
 */
import type { CampaignChanges, CampaignForm } from '@/api';
import { asHtml } from '@/lib/emailHtml';

export interface Email { subject: string; body_html: string }

export interface FollowUp extends Email {
  key: string;
  /** Known once saved. Emails already waiting for this follow-up belong to it. */
  id: number | null;
  /** How long after the email before it. */
  delay_seconds: number;
}

export interface CampaignDraft {
  name: string;
  contact_list: string;
  /** Mailbox ids, or null for every active one. */
  sender_ids: number[] | null;
  /** The first email. With more than one, people get them in turn. */
  versions: Email[];
  followUps: FollowUp[];
  start_time: string;
  end_time: string;
  /** 1 is Monday. */
  send_days: number[];
  /** null is the server's clock (campaigns from before there was a choice). */
  time_zone: string | null;
  send_order: 'series' | 'random';
}

export const MAX_FOLLOW_UPS = 5;
export const MAX_VERSIONS = 5;
const DAY = 86400;

export const emptyEmail = (): Email => ({ subject: '', body_html: '' });
export const versionName = (index: number) => String.fromCharCode(65 + index);
/** Emails count from 1; the follow-ups come after the first one. */
export const emailName = (step: number) => (step === 1 ? 'First email' : `Follow-up ${step - 1}`);

const newKey = () => Math.random().toString(36).slice(2);

/** The shortest wait to choose, in days. */
export const SHORTEST_WAIT = 0.1;
export const daysOf = (seconds: number) => Math.max(SHORTEST_WAIT, Math.round((seconds / DAY) * 10) / 10);
export const secondsOf = (days: number) => Math.round(days * DAY);

export const newFollowUp = (howManyBefore: number): FollowUp => ({
  ...emptyEmail(), key: newKey(), id: null, delay_seconds: secondsOf(howManyBefore === 0 ? 3 : 4),
});

export const newDraft = (time_zone: string): CampaignDraft => ({
  name: '', contact_list: '', sender_ids: null, versions: [emptyEmail()], followUps: [],
  start_time: '08:00', end_time: '18:00', send_days: [1, 2, 3, 4, 5], time_zone, send_order: 'series',
});

const emailOf = ({ subject, body_html }: Email): Email => ({ subject, body_html });

/** A saved campaign, just as it is stored. */
export function draftFrom(form: CampaignForm): CampaignDraft {
  const versions = form.content_mode === 'rotation' && form.content_variations?.length ? form.content_variations.map(emailOf) : [emailOf(form)];
  return {
    name: form.name, contact_list: form.contact_list, sender_ids: form.sender_ids, versions,
    followUps: form.steps.map((s) => ({ ...emailOf(s), key: newKey(), id: s.id, delay_seconds: s.delay_seconds })),
    start_time: form.start_time, end_time: form.end_time, send_days: form.send_days, time_zone: form.time_zone, send_order: form.send_order,
  };
}

/**
 * Bring an older campaign up to date: mailboxes that are gone drop out, text
 * typed without HTML keeps its lines, and a draft without a time zone gets one.
 */
export function upToDate(draft: CampaignDraft, { mailboxes, time_zone }: { mailboxes: number[]; time_zone?: string }): CampaignDraft {
  const left = draft.sender_ids?.filter((id) => mailboxes.includes(id));
  const withLines = <T extends Email>(email: T): T => ({ ...email, body_html: asHtml(email.body_html) });
  return {
    ...draft,
    sender_ids: left?.length ? left : null,
    versions: draft.versions.map(withLines),
    followUps: draft.followUps.map(withLines),
    time_zone: draft.time_zone ?? time_zone ?? null,
  };
}

/** What the server stores for this draft. */
export function changesOf(draft: CampaignDraft): CampaignChanges {
  const { versions, followUps, name, ...rest } = draft;
  const several = versions.length > 1;
  return {
    ...rest,
    name: name.trim(),
    ...emailOf(versions[0]),
    content_mode: several ? 'rotation' : 'single',
    content_variations: several ? versions.map(emailOf) : null,
    steps: followUps.map(({ key: _key, ...step }, i) => ({ ...step, step_number: i + 2 })),
  };
}

/** The saved follow-ups' ids, put with the ones they belong to (some may have moved or gone meanwhile). */
export function withIds(draft: CampaignDraft, saved: CampaignDraft, ids: number[]): CampaignDraft {
  const idOf = new Map(saved.followUps.map((f, i) => [f.key, ids[i] ?? null]));
  return { ...draft, followUps: draft.followUps.map((f) => ({ ...f, id: idOf.get(f.key) ?? f.id })) };
}

/** What a follow-up's readers see as its subject: its own, or a reply to the email before it. */
export function subjectOf(draft: CampaignDraft, followUp: number, version = 0): string {
  let subject = draft.versions[version]?.subject || draft.versions[0].subject;
  for (const f of draft.followUps.slice(0, followUp + 1)) {
    subject = f.subject.trim() || (!subject.trim() || /^re:/i.test(subject.trim()) ? subject : `Re: ${subject.trim()}`);
  }
  return subject;
}

/** The day a follow-up goes out, counting the first email's day as 1. */
export function dayOf(draft: CampaignDraft, followUp: number): number {
  const wait = draft.followUps.slice(0, followUp + 1).reduce((sum, f) => sum + f.delay_seconds, 0);
  return Math.floor(wait / DAY) + 1;
}
