/**
 * api.ts — Type-safe API client for Peak Xender server connection.
 *
 * Automatically handles dev vs prod baseUrl selection, sets the security PIN
 * headers from sessionStorage, and processes JSON responses.
 */

const getApiBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (import.meta.env.DEV) {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    return `http://${hostname}:3000`;
  }
  return '';
};

const BASE_URL = getApiBaseUrl();

// ---------------------------------------------------------------------------
// TypeScript Interfaces
// ---------------------------------------------------------------------------

export interface Account {
  id: number;
  email: string;
  status: 'active' | 'paused';
  daily_sent: number;
  last_reset: string | null;
  display_name: string;
  type: 'oauth' | 'smtp';
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: number | null;
  created_at: string;
  /** Sending pace (server fills defaults) */
  daily_limit?: number;
  today_limit?: number;
  ramp_enabled?: number;
  ramp_start?: number;
  ramp_days?: number;
  ramp_day?: number | null;
  ramping?: boolean;
  min_gap_seconds?: number;
  max_gap_seconds?: number;
  next_send_at?: string | null;
  /** Other addresses Gmail verified for it. null: not looked up yet. */
  aliases?: MailboxAlias[] | null;
  /** The address emails go out from. */
  send_as?: string;
  /** Where answers go, when that isn't the address they came from. */
  reply_to?: string | null;
  /** The regular check: when, and what was wrong. */
  checked_at?: string | null;
  check_problem?: MailboxProblem | null;
  /** Replies to it come in here. Always for Gmail; other mailboxes need an incoming server. */
  receives?: boolean;
  imap_host?: string | null;
  imap_port?: number | null;
  imap_user?: string | null;
  imap_problem?: 'signin' | 'connection' | null;
}

export type MailboxProblem = 'signin' | 'connection' | 'alias';
export interface MailboxAlias { email: string; name?: string }

export interface Contact {
  id: number;
  list_name: string;
  email: string;
  fields?: Record<string, string>;
  created_at: string;
}

export type VerifyStatus = 'valid' | 'risky' | 'invalid';

/** Someone on a list. */
export interface ContactPerson {
  id: number;
  email: string;
  fields: Record<string, string>;
  verify_status: VerifyStatus | null;
  verify_reason: string | null;
  do_not_contact: boolean;
}

export interface ContactHistory {
  sends: { id: number; campaign_id: number | null; campaign_name: string | null; status: string; error: string | null; subject: string | null; body: string | null; scheduled_at: string | null; sent_at: string | null }[];
  replies: { id: number; subject: string | null; text: string; created_at: string }[];
}

export interface DashboardSender {
  id: number;
  email: string;
  display_name: string;
  type: string;
  status: string;
  daily_sent: number;
  daily_limit: number;
  /** Today's limit: lower than daily_limit while the mailbox warms up. */
  today_limit: number;
  ramp_day: number | null;
  ramp_days: number;
  next_send_at: string | null;
  /** Emails queued on this mailbox in campaigns that are sending. */
  waiting: number;
  /** What stops it from sending, from its latest attempt. */
  problem: 'limit' | MailboxProblem | null;
  /** The address that is gone from Gmail, when that's the problem. */
  send_as?: string | null;
}

export interface DashboardCampaign {
  id: number;
  name: string;
  status: string;
  total_contacts: number;
  sent: number;
  waiting: number;
  failed: number;
  replied: number;
  /** People who got the first email. */
  reached: number;
  followups_waiting: number;
  /** Something has been due for half an hour and nothing explains the wait. */
  stuck: boolean;
}

export interface DashboardSend {
  id: number;
  recipient_email: string;
  status: string;
  error: string | null;
  campaign_name: string | null;
  account_email: string | null;
  at: string | null;
}

export interface DashboardData {
  stats: {
    pending: number;
    unread_replies: number;
    /** Emails you can still send today across all mailboxes. */
    room_today: number;
    opens: number;
    clicks: number;
  };
  time_zone: string;
  /** The last 7 days in your time zone, oldest first; the last one is today. */
  daily: { date: string; sent: number; failed: number }[];
  last_failure: string | null;
  senders: DashboardSender[];
  progress: DashboardCampaign[];
  latest: DashboardSend[];
  auto_paused: { detail: string; at: string | null } | null;
  setup: { mailbox: boolean; contacts: boolean; campaign: boolean };
}

export interface SearchResults {
  campaigns: { id: number; name: string; status: string }[];
  lists: { list_name: string; count: number }[];
  contacts: { id: number; email: string; list_name: string }[];
  templates: { id: number; name: string }[];
}

export interface ContactListInfo {
  list_name: string;
  count: number;
  valid: number;
  risky: number;
  invalid: number;
  unchecked: number;
}

export interface LaunchSkipped { unsubscribed: number; invalid: number; malformed: number; duplicate: number; total: number }

export interface LaunchResult {
  success: boolean;
  message: string;
  campaign_id?: number;
  processing_started?: boolean;
  processing_error?: string;
  recipients_count?: number;
  accounts_count?: number;
  skipped?: LaunchSkipped;
}

export type CampaignStatus = 'draft' | 'sending' | 'paused' | 'completed';

/** What a running campaign is waiting for. */
export interface NextSend {
  next_send_at: string | null;
  /** Why none of its mailboxes can send. */
  blocked: 'paused' | 'signin' | 'removed' | null;
  /** Something has been due for half an hour and nothing explains the wait. */
  stuck: boolean;
}

/** One campaign in the list. */
export interface Campaign extends NextSend {
  id: number;
  name: string;
  status: CampaignStatus;
  contact_list: string;
  created_at: string | null;
  people: number;
  /** People who got the first email. */
  reached: number;
  sent: number;
  waiting: number;
  failed: number;
  replied: number;
  opened: number;
  clicked: number;
  follow_ups: number;
  versions: number;
}

export interface CampaignStep {
  id: number | null;
  /** Follow-ups count from 2. */
  step_number: number;
  subject: string;
  body_html: string;
  /** How long after the email before it. */
  delay_seconds: number;
}

/** When a campaign sends. Day 1 is Monday; no time zone means the server's clock. */
export interface CampaignSchedule {
  start_time: string;
  end_time: string;
  time_zone: string | null;
  send_days: number[];
}

/** A campaign as the composer saves it. */
export interface CampaignChanges extends CampaignSchedule {
  name: string;
  subject: string;
  body_html: string;
  contact_list: string;
  /** Mailbox ids, or null for every active one. */
  sender_ids: number[] | null;
  send_order: 'series' | 'random';
  content_mode: 'single' | 'rotation';
  content_variations: { subject: string; body_html: string }[] | null;
  steps: CampaignStep[];
}

export interface CampaignForm extends CampaignChanges {
  id: number;
  status: CampaignStatus;
  editable: boolean;
  people: number;
  /** A few of the people it is for, to preview with. */
  samples: SamplePerson[];
}

export interface SamplePerson { email: string; fields?: unknown }

export interface QuickSendData {
  subject: string;
  body_html: string;
  recipients: Record<string, string>[];
  /** null is every active mailbox. */
  sender_ids?: number[] | null;
  start_time?: string;
  end_time?: string;
  time_zone?: string;
}

/** What the composer's Review step shows. */
export interface CampaignReview {
  people: number;
  skipped: LaunchSkipped;
  risky: number;
  unchecked: number;
  /** Placeholders some people have nothing for, and what one of them sees instead. */
  missing: { field: string; people: number; shows: string }[];
  senders: { id: number; email: string; type: string }[];
  first_send_at: string;
  sending_days: number;
  minutes: number;
  problems: { step: 'basics' | 'email' | 'followups'; message: string }[];
}

export interface CampaignSummary extends NextSend {
  campaign: CampaignSchedule & {
    id: number; name: string; status: CampaignStatus; contact_list: string; total_contacts: number; created_at: string | null;
    send_order: 'series' | 'random'; versions: number;
  };
  senders: { id: number; email: string; type: string; status: string; problem: DashboardSender['problem']; daily_sent: number; today_limit: number }[];
  steps: { step_number: number; subject: string; delay_seconds: number | null; sent: number; waiting: number; failed: number; opened: number; clicked: number; replied: number }[];
  totals: { people: number; sent: number; waiting: number; failed: number; opened: number; clicked: number; replied: number; unsubscribed: number };
  failures: { reason: string; people: number }[];
}

export type PersonState = 'waiting' | 'sent' | 'replied' | 'failed' | 'unsubscribed';

/** One person in a campaign. step and at belong to the state: the email they wait for, or the last one they got. */
export interface CampaignPerson {
  email: string;
  name: string;
  state: PersonState;
  step: number;
  at: string | null;
  error: string | null;
}

export interface CampaignPeople {
  counts: Record<PersonState | 'all', number>;
  total: number;
  rows: CampaignPerson[];
}

export interface CampaignPersonDetail extends CampaignPerson {
  emails: {
    id: number; step: number; status: 'pending' | 'sent' | 'failed'; at: string | null; sender: string | null;
    subject: string; body_html: string; error: string | null; opened: boolean; clicked: boolean;
  }[];
}

export interface CampaignEvent {
  id: number;
  email: string | null;
  status: string;
  sender: string | null;
  at: string | null;
  reason: string | null;
  retry_at: string | null;
}

export interface CampaignPreview {
  recipient_email: string;
  sender_email: string;
  /** No contacts yet: these people are examples. */
  made_up: boolean;
  version: number | null;
  subject: string;
  body_html: string;
}

/** What happened when a campaign's due emails were sent right away. */
export interface SendNowResult {
  success: boolean;
  processing_started: boolean;
  processing_error: string | null;
  sent: number;
  failed: number;
  send_error: string | null;
  waiting: number;
}

export interface Suppression { email: string; source: string; created_at: string }

export interface ManualSend { id: number; method: string; recipient_count: number; subject: string | null; detail: string | null; sent_at: string }

export interface InboxFilters { limit?: number; unread?: boolean; sentiment?: ReplyKind; account_id?: number; campaign_id?: number; q?: string }

export interface QueueItem {
  id: number;
  campaign_id: number;
  recipient_email: string;
  account_id: number | null;
  status: 'pending' | 'sending' | 'sent' | 'failed';
  scheduled_at: string;
  sent_at: string | null;
  error: string | null;
}

export interface QueueStats {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  sending: number;
}

export interface LogItem {
  id: number;
  campaign_id: number | null;
  account_id: number | null;
  recipient_email: string | null;
  status: string;
  message: string;
  created_at: string;
  queue_id?: number | null;
  sender_email?: string;
  campaign_name?: string;
  /** Why it failed, in plain words. */
  reason?: string | null;
  final_subject?: string;
  final_body?: string;
}

export interface Template {
  id: number;
  name: string;
  subject: string;
  body_html: string;
  body_plain: string;
  created_at: string;
}

export interface AIConfig {
  configured: boolean;
  provider?: string;
  baseUrl?: string;
  model?: string;
  maskedApiKey?: string;
}

/** AI settings as typed. An empty key means the saved one, if it's for the same service. */
export interface AIWanted {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface AIModel {
  id: string;
  name: string;
  /** null when the service doesn't say. */
  free: boolean | null;
}

export interface AIRules {
  knowledge?: string;
  initial?: string;
  followup_1?: string;
  followup_2?: string;
  objection?: string;
}

export type ReplyKind = 'hot_lead' | 'question' | 'unsubscribe' | 'out_of_office' | 'neutral';

interface ReplySender {
  sender_email: string;
  contact_list?: string | null;
  contact_fields?: Record<string, string>;
  store_url?: string;
  store_name?: string;
}

/** A reply in the list. */
export interface InboxMessage extends ReplySender {
  id: number;
  account_id: number | null;
  account_email: string | null;
  subject: string | null;
  /** The first words they wrote. */
  snippet: string;
  sentiment: ReplyKind;
  is_read: number;
  created_at: string;
  /** When you answered it here. */
  replied_at: string | null;
}

/** One reply in full. */
export interface InboxMessageDetail extends Omit<InboxMessage, 'snippet'> {
  text: string;
  /** The earlier emails repeated under it. */
  quoted: string;
  reply_text: string | null;
  /** The mailbox an answer goes out from, or why there is none. */
  reply_from: string | null;
  reply_problem: string | null;
  campaign: { id: number; name: string } | null;
  do_not_contact: boolean;
}

export interface InboxSummary { all: number; unread: number; kinds: Partial<Record<ReplyKind, number>>; can_receive: boolean }
export interface InboxCheck { success: boolean; message: string; newMessages: number; failures: { account: string; error: string }[] }

export interface PlanLimits { mailboxes: number; contacts: number; dailySends: number }

export interface MyAccount {
  id: number;
  email: string;
  name: string;
  picture?: string;
  role: string;
  status: string;
  created_at: string;
  last_login?: string;
  is_admin: boolean;
  limits: PlanLimits;
  usage: { mailboxes: number; contacts: number; sentToday: number };
}

export interface SignedInDevice {
  id: string;
  user_agent: string;
  ip_address: string;
  created_at: string;
  last_seen_at?: string | null;
  current: boolean;
}

export interface AccountEvent { id: number; type: string; detail: string; created_at: string }

export interface AdminOverview {
  users: number;
  suspended: number;
  new_this_week: number;
  mailboxes: number;
  sent_today: number;
  sending_campaigns: number;
}

export interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: string;
  status: string;
  suspended_reason?: string | null;
  created_at: string;
  last_login?: string;
  max_mailboxes: number | null;
  max_contacts: number | null;
  max_daily_sends: number | null;
  mailboxes: number;
  contacts: number;
  sent_today: number;
  campaigns: number;
  limits: PlanLimits;
}

// ---------------------------------------------------------------------------
// Base Fetch Wrapper
// ---------------------------------------------------------------------------

import { navigateToRoute } from './lib/router';

/** Clear expired token and redirect to login page */
function handleAuthError() {
  localStorage.removeItem('auth_token');
  // Only redirect if not already on login or landing page
  const path = window.location.pathname;
  if (path !== '/login' && path !== '/') {
    navigateToRoute('/login', { replace: true });
  }
}

async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  
  // Set default headers
  const headers = new Headers(options.headers || {});
  
  // Add JSON content type if sending body
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Inject JWT Bearer token from localStorage if present
  const token = localStorage.getItem('auth_token');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });

  // A suspended account is signed out and told why.
  if (res.status === 403) {
    const body = await res.clone().json().catch(() => ({}));
    if (body && body.code === 'suspended') {
      localStorage.removeItem('auth_token');
      navigateToRoute('/login?auth_error=suspended', { replace: true });
      throw new Error(body.error || 'This account is suspended.');
    }
  }

  // Global 401 handler: token expired or invalid → clear & redirect
  if (res.status === 401) {
    handleAuthError();
    let errMsg = 'Session expired. Please log in again.';
    try {
      const errBody = await res.json();
      if (errBody.message || errBody.error) {
        errMsg = errBody.message || errBody.error;
      }
    } catch {
      // Ignore parsing error
    }
    throw new Error(errMsg);
  }
  
  if (!res.ok) {
    let errMsg = `API Error: ${res.statusText} (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody.message || errBody.error) {
        errMsg = errBody.message || errBody.error;
      }
    } catch {
      // Ignore parsing error
    }
    throw new Error(errMsg);
  }

  // Handle empty or redirect responses if needed
  if (res.status === 204) {
    return {} as T;
  }

  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// API Methods
// ---------------------------------------------------------------------------

export const api = {
  // Accounts
  /** Days are counted in the time zone saved in Settings, or this device's if none is saved. */
  getDashboardData: () => apiFetch<DashboardData>(`/api/dashboard?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || '')}`),
  getAccounts: () => apiFetch<Account[]>('/api/accounts'),
  getAuthUrl: () => apiFetch<{ url: string }>('/api/accounts/auth-url', { method: 'POST' }),
  deleteAccount: (id: number) => apiFetch<{ success: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),
  testAccount: (id: number, to: string) => apiFetch<{ success: boolean; message: string }>(`/api/accounts/${id}/test`, {
    method: 'POST',
    body: JSON.stringify({ to })
  }),
  resetAccount: (id: number) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/reset`, { method: 'POST' }),
  pauseAccount: (id: number) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/pause`, { method: 'POST' }),
  resumeAccount: (id: number) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/resume`, { method: 'POST' }),
  updatePacing: (id: number, data: {
    daily_limit?: number;
    ramp_enabled?: boolean;
    ramp_start?: number;
    ramp_days?: number;
    min_gap_seconds?: number;
    max_gap_seconds?: number;
    restart_ramp?: boolean;
  }) => apiFetch<{ success: boolean; today_limit: number; ramp_day: number | null; ramp_days: number; ramping: boolean }>(`/api/accounts/${id}/pacing`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  checkMailbox: (id: number) => apiFetch<{ checked_at: string; problem: MailboxProblem | null }>(`/api/accounts/${id}/check`, { method: 'POST' }),
  refreshAliases: (id: number) => apiFetch<{ aliases: MailboxAlias[] }>(`/api/accounts/${id}/addresses/refresh`, { method: 'POST' }),
  updateAddresses: (id: number, data: { send_as: string; reply_to: string }) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/addresses`, { method: 'PUT', body: JSON.stringify(data) }),
  updateDisplayName: (id: number, displayName: string) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/display-name`, {
    method: 'PUT',
    body: JSON.stringify({ display_name: displayName })
  }),
  connectSmtp: (data: {
    email: string;
    smtp_host: string;
    smtp_port: number;
    smtp_user: string;
    smtp_pass: string;
    smtp_secure: boolean;
    display_name?: string;
  }) => apiFetch<{ success: boolean; id: number; replies: boolean; message: string }>('/api/accounts/smtp', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  /** Where replies come in. Without a host they're no longer read. */
  saveIncoming: (id: number, data: { host: string; port?: number; user?: string; pass?: string }) => apiFetch<{ success: boolean }>(`/api/accounts/${id}/incoming`, { method: 'PUT', body: JSON.stringify(data) }),
  sendDirectEmail: (data: {
    account_id?: number | null;
    to: string;
    subject?: string;
    html_body?: string;
    text_body?: string;
  }) => apiFetch<{ success: boolean; message: string }>('/api/accounts/send-direct', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Campaigns
  getCampaigns: () => apiFetch<Campaign[]>('/api/campaigns'),
  /** Make a draft (no id yet) or save changes to one. step_ids are the follow-ups' ids, in order. */
  saveCampaign: (id: number | null, data: CampaignChanges) => {
    const body = JSON.stringify(data);
    return apiFetch<{ success: boolean; id: number; step_ids: number[] }>(id ? `/api/campaigns/${id}` : '/api/campaigns', {
      method: id ? 'PUT' : 'POST',
      body,
      // Finishes even if the page closes meanwhile; browsers allow that up to 64 KB.
      keepalive: body.length < 60_000,
    });
  },
  duplicateCampaign: (id: number) => apiFetch<{ success: boolean; id: number; name: string; people: number }>(`/api/campaigns/${id}/duplicate`, { method: 'POST' }),
  deleteCampaign: (id: number) => apiFetch<{ success: boolean }>(`/api/campaigns/${id}`, { method: 'DELETE' }),
  launchCampaign: (id: number) => apiFetch<LaunchResult>(`/api/campaigns/${id}/launch`, { method: 'POST' }),
  /** One-off send to a pasted list, through the normal campaign path. */
  quickSend: (data: QuickSendData) => apiFetch<LaunchResult>('/api/campaigns/quick-send', { method: 'POST', body: JSON.stringify(data) }),
  /** Who of these people can be emailed, and what's missing. Nothing is saved or sent. */
  reviewQuickSend: (data: QuickSendData) => apiFetch<CampaignReview & { emails: string[] }>('/api/campaigns/quick-send/review', { method: 'POST', body: JSON.stringify(data) }),
  sendQuickTest: (email: { subject: string; body_html: string; account_id?: number; to?: string; fields?: unknown }) =>
    apiFetch<{ success: boolean; to: string; from: string }>('/api/campaigns/quick-send/test', { method: 'POST', body: JSON.stringify(email) }),
  getCampaignForm: (id: number) => apiFetch<CampaignForm>(`/api/campaigns/${id}/form`),
  getCampaignReview: (id: number) => apiFetch<CampaignReview>(`/api/campaigns/${id}/review`),
  getCampaignSummary: (id: number) => apiFetch<CampaignSummary>(`/api/campaigns/${id}/summary`),
  /** Send yourself one of its emails, as it is on the screen. */
  sendCampaignTest: (id: number, email: { subject: string; body_html: string; account_id?: number; to?: string }) =>
    apiFetch<{ success: boolean; message: string; to: string; from: string }>(`/api/campaigns/${id}/test`, { method: 'POST', body: JSON.stringify(email) }),
  sendTemplateTest: (id: number, opts: { account_id?: number; to?: string } = {}) =>
    apiFetch<{ success: boolean; message: string }>(`/api/templates/${id}/test`, { method: 'POST', body: JSON.stringify(opts) }),

  // Do not contact
  getSuppressions: (q = '', limit = 100, offset = 0) =>
    apiFetch<{ items: Suppression[]; total: number }>(`/api/suppressions?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`),
  addSuppressions: (emails: string[]) => apiFetch<{ success: boolean; added: number; skipped_invalid: number }>('/api/suppressions', { method: 'POST', body: JSON.stringify({ emails }) }),
  removeSuppression: (email: string) => apiFetch<{ success: boolean }>(`/api/suppressions/${encodeURIComponent(email)}`, { method: 'DELETE' }),

  // Preferences (saved on the server, follow you to every device)
  getPreferences: () => apiFetch<Record<string, unknown>>('/api/preferences'),
  setPreference: (key: string, value: unknown) => apiFetch<{ success: boolean }>(`/api/preferences/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  resetPreference: (key: string) => apiFetch<{ success: boolean }>(`/api/preferences/${encodeURIComponent(key)}`, { method: 'DELETE' }),

  // Send Tracker history
  /** Search box: your campaigns, lists, contacts and templates (5 of each). */
  search: (q: string) => apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(q)}`),
  getManualSends: (limit = 200) => apiFetch<ManualSend[]>(`/api/manual-sends?limit=${limit}`),
  addManualSends: (items: { client_id?: string; method: string; recipient_count: number; subject?: string; detail?: string; sent_at?: string }[]) =>
    apiFetch<{ success: boolean; added: number }>('/api/manual-sends', { method: 'POST', body: JSON.stringify({ items }) }),
  deleteManualSend: (id: number) => apiFetch<{ success: boolean }>(`/api/manual-sends/${id}`, { method: 'DELETE' }),
  /** Send what a campaign has due right now. */
  retryProcessing: (id: number) => apiFetch<SendNowResult>(`/api/campaigns/${id}/retry-processing`, { method: 'POST' }),
  /** Put its failed emails back in line. */
  retryAll: (id: number) => apiFetch<SendNowResult & { requeued: number }>(`/api/campaigns/${id}/retry-all`, { method: 'POST' }),
  pauseCampaign: (id: number) => apiFetch<{ success: boolean }>(`/api/campaigns/${id}/pause`, { method: 'POST' }),
  resumeCampaign: (id: number) => apiFetch<{ success: boolean }>(`/api/campaigns/${id}/resume`, { method: 'POST' }),
  previewCampaign: (id: number, step: number, count: number) => apiFetch<CampaignPreview[]>(`/api/campaigns/${id}/preview?step=${step}&count=${count}`),
  getCampaignPeople: (id: number, { q = '', status = '', limit = 50, offset = 0 }: { q?: string; status?: string; limit?: number; offset?: number } = {}) =>
    apiFetch<CampaignPeople>(`/api/campaigns/${id}/recipients?q=${encodeURIComponent(q)}&status=${status}&limit=${limit}&offset=${offset}`),
  getCampaignPerson: (id: number, email: string) => apiFetch<CampaignPersonDetail>(`/api/campaigns/${id}/recipients/${encodeURIComponent(email)}`),
  /** Newest first; `before` is the last id you have. */
  getCampaignActivity: (id: number, before = 0, limit = 50) => apiFetch<CampaignEvent[]>(`/api/campaigns/${id}/activity?before=${before}&limit=${limit}`),
  updateCampaignRecipientStatus: (id: number, email: string, status: 'replied' | 'unsubscribed') => apiFetch<{ success: boolean }>(`/api/campaigns/${id}/recipients/status`, {
    method: 'POST',
    body: JSON.stringify({ email, status })
  }),

  // Contacts
  getContactLists: () => apiFetch<ContactListInfo[]>('/api/contacts/lists'),
  getContactHistory: (email: string) => apiFetch<ContactHistory>(`/api/contacts/history/${encodeURIComponent(email)}`),
  getListPeople: ({ list, q = '', status = '', limit }: { list: string; q?: string; status?: VerifyStatus | 'unchecked' | ''; limit: number }) =>
    apiFetch<{ items: ContactPerson[]; total: number }>(`/api/contacts/list/people?${new URLSearchParams({ list, q, status, limit: String(limit) })}`),
  getContacts: (listName: string, limit?: number, offset?: number) => {
    const params = [];
    if (limit !== undefined) params.push(`limit=${limit}`);
    if (offset !== undefined) params.push(`offset=${offset}`);
    const query = params.length > 0 ? `?${params.join('&')}` : '';
    return apiFetch<Contact[]>(`/api/contacts/${encodeURIComponent(listName)}${query}`);
  },
  importBulkContacts: (listName: string, contacts: { email: string; fields?: Record<string, string> }[]) => {
    return apiFetch<{ success: boolean; added: number; skipped: number; total: number }>('/api/contacts/import-bulk', {
      method: 'POST',
      body: JSON.stringify({ list_name: listName, contacts })
    });
  },
  deleteContactList: (listName: string) => apiFetch<{ success: boolean; deleted: number }>(`/api/contacts/${encodeURIComponent(listName)}`, {
    method: 'DELETE'
  }),
  /** A portion of a list; `last` says where to go on from. */
  verifyContactList: (listName: string, what: { after?: number; only?: 'unchecked'; ids?: number[] } = {}) =>
    apiFetch<{ summary: { total: number; valid: number; risky: number; invalid: number }; last: number | null }>(`/api/contacts/${encodeURIComponent(listName)}/verify`, { method: 'POST', body: JSON.stringify(what) }),
  correctContact: (listName: string, id: number, email: string) => apiFetch<{ success: boolean; email: string }>(`/api/contacts/${encodeURIComponent(listName)}/correct`, { method: 'POST', body: JSON.stringify({ id, email }) }),
  removeContacts: (listName: string, who: { ids: number[] } | { status: 'invalid' }) => apiFetch<{ success: boolean; removed: number }>(`/api/contacts/${encodeURIComponent(listName)}/remove`, {
    method: 'POST',
    body: JSON.stringify(who)
  }),

  // Queue & Logs
  getQueueItems: (campaignId: number, status?: string) => {
    const query = status ? `?status=${status}` : '';
    return apiFetch<QueueItem[]>(`/api/queue/${campaignId}${query}`);
  },
  getQueueStats: (campaignId: number) => apiFetch<QueueStats>(`/api/queue/${campaignId}/stats`),
  getRecentLogs: (limit?: number) => {
    const query = limit ? `?limit=${limit}` : '';
    return apiFetch<LogItem[]>(`/api/queue/logs/recent${query}`);
  },

  // Templates
  getTemplates: () => apiFetch<Template[]>('/api/templates'),
  getTemplate: (id: number) => apiFetch<Template>(`/api/templates/${id}`),
  createTemplate: (data: Partial<Template>) => apiFetch<{ success: boolean; id: number }>('/api/templates', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  updateTemplate: (id: number, data: Partial<Template>) => apiFetch<{ success: boolean }>(`/api/templates/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  }),
  deleteTemplate: (id: number) => apiFetch<{ success: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),

  // Device/IP state persistence
  getDeviceState: (deviceId: string) => apiFetch<unknown>(`/api/contacts/state/retrieve?device_id=${encodeURIComponent(deviceId)}`),
  saveDeviceState: (deviceId: string, stateData: unknown) => apiFetch<{ success: boolean }>('/api/contacts/state/save', {
    method: 'POST',
    body: JSON.stringify({ device_id: deviceId, state_data: stateData })
  }),

  // Auth
  getLoginUrl: () => apiFetch<{ url: string }>('/api/auth/google-url'),
  getCurrentUser: () => apiFetch<{ id: number; email: string; name: string; role: string; picture?: string; is_admin?: boolean }>('/api/auth/me'),
  updateProfile: (name: string, picture: string) => apiFetch<{ success: boolean; message: string }>('/api/auth/profile', {
    method: 'POST',
    body: JSON.stringify({ name, picture }),
  }),
  getSettings: () => apiFetch<{
    IS_ADMIN?: string;
    ADMIN_EMAIL?: string;
    ADMIN_EMAIL_FROM_ENV?: string;
    TRACKING_BASE_URL?: string;
    SCHEDULER_BATCH_SIZE?: string;
    DAILY_LIMIT_DEFAULT: string;
    COMPANY_NAME?: string;
    TIME_ZONE?: string;
    SCHEDULER_ENABLED: string;
    GOOGLE_OAUTH_CONFIGURED?: string;
  }>('/api/auth/settings'),
  updateSettings: (settings: {
    ADMIN_EMAIL?: string;
    TRACKING_BASE_URL?: string;
    SCHEDULER_BATCH_SIZE?: string;
    DAILY_LIMIT_DEFAULT?: string;
    COMPANY_NAME?: string;
    TIME_ZONE?: string;
  }) => apiFetch<{ success: boolean; message: string }>('/api/auth/settings', {
    method: 'POST',
    body: JSON.stringify(settings),
  }),
  /** Sign out this device: the server revokes the session, then the token is dropped here. */
  logout: async () => {
    try {
      if (localStorage.getItem('auth_token')) {
        await apiFetch<{ success: boolean }>('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Already signed out on the server; clear locally anyway.
    }
    localStorage.removeItem('auth_token');
    sessionStorage.removeItem('access_pin');
    localStorage.removeItem('peak:prefs'); // layout choices belong to the account, not the device
    return { success: true };
  },

  // Your account
  getMyAccount: () => apiFetch<MyAccount>('/api/me'),
  getMySessions: () => apiFetch<SignedInDevice[]>('/api/me/sessions'),
  revokeMySession: (sid: string) => apiFetch<{ success: boolean }>(`/api/me/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' }),
  revokeOtherSessions: () => apiFetch<{ success: boolean; revoked: number }>('/api/me/sessions/revoke-all', { method: 'POST' }),
  getMyEvents: (limit = 50) => apiFetch<AccountEvent[]>(`/api/me/events?limit=${limit}`),
  exportMyData: () => apiFetch<Record<string, unknown>>('/api/me/export'),
  deleteMyAccount: (confirmEmail: string) => apiFetch<{ success: boolean }>('/api/me', {
    method: 'DELETE',
    body: JSON.stringify({ confirm_email: confirmEmail }),
  }),

  // Platform admin
  getAdminOverview: () => apiFetch<AdminOverview>('/api/admin/overview'),
  getAdminUsers: () => apiFetch<AdminUser[]>('/api/admin/users'),
  suspendUser: (id: number, reason: string) => apiFetch<{ success: boolean }>(`/api/admin/users/${id}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }),
  restoreUser: (id: number) => apiFetch<{ success: boolean }>(`/api/admin/users/${id}/restore`, { method: 'POST' }),
  setUserLimits: (id: number, limits: { max_mailboxes: number | null; max_contacts: number | null; max_daily_sends: number | null }) =>
    apiFetch<{ success: boolean }>(`/api/admin/users/${id}/limits`, { method: 'POST', body: JSON.stringify(limits) }),

  // AI Integration
  getAIConfig: () => apiFetch<AIConfig>('/api/ai/config'),
  saveAIConfig: (wanted: AIWanted) => apiFetch<{ success: boolean; message: string }>('/api/ai/config', { method: 'POST', body: JSON.stringify(wanted) }),
  /** Tries these settings, saved or not. */
  testAIConnection: (wanted: AIWanted) => apiFetch<{ success: boolean }>('/api/ai/test', { method: 'POST', body: JSON.stringify(wanted) }),
  /** What this service offers for writing. */
  getAIModels: (wanted: Omit<AIWanted, 'model'>) => apiFetch<{ models: AIModel[] }>('/api/ai/models', { method: 'POST', body: JSON.stringify(wanted) }),
  getAIRules: () => apiFetch<AIRules>('/api/ai/rules'),
  saveAIRules: (rules: AIRules) => apiFetch<{ success: boolean; message: string }>('/api/ai/rules', {
    method: 'POST',
    body: JSON.stringify({ rules })
  }),
  aiGenerate: (data: { prompt: string; stage?: string; contactFields?: Record<string, string> }) => apiFetch<{ success: boolean; subject: string; body_html: string }>('/api/ai/generate', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  aiRewrite: (data: { subject?: string; body: string; instruction?: string }) => apiFetch<{ success: boolean; subject: string; body_html: string }>('/api/ai/rewrite', {
    method: 'POST',
    body: JSON.stringify(data)
  }),
  aiSpintax: (text: string) => apiFetch<{ success: boolean; spintax: string }>('/api/ai/spintax', {
    method: 'POST',
    body: JSON.stringify({ text })
  }),
  aiSubjects: (body: string, count?: number) => apiFetch<{ success: boolean; subjects: string[] }>('/api/ai/subjects', {
    method: 'POST',
    body: JSON.stringify({ body, count })
  }),
  aiReplyDraft: (data: { incomingSubject?: string; incomingBody: string; senderEmail: string; contactFields?: Record<string, string> }) => apiFetch<{ success: boolean; replyDraft: string }>('/api/ai/reply-draft', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  // Inbox & Two-Way Receiving
  getInboxMessages: (filters: number | InboxFilters = {}) => {
    const f: InboxFilters = typeof filters === 'number' ? { limit: filters } : filters;
    const p = new URLSearchParams();
    if (f.limit) p.set('limit', String(f.limit));
    if (f.unread) p.set('unread', '1');
    if (f.sentiment) p.set('sentiment', f.sentiment);
    if (f.account_id) p.set('account_id', String(f.account_id));
    if (f.campaign_id) p.set('campaign_id', String(f.campaign_id));
    if (f.q) p.set('q', f.q);
    const qs = p.toString();
    return apiFetch<InboxMessage[]>(`/api/inbox${qs ? `?${qs}` : ''}`);
  },
  getInboxSummary: () => apiFetch<InboxSummary>('/api/inbox/summary'),
  getInboxMessage: (id: number) => apiFetch<InboxMessageDetail>(`/api/inbox/${id}`),
  syncInbox: () => apiFetch<InboxCheck>('/api/inbox/sync', { method: 'POST' }),
  markInboxRead: (id: number, is_read = true) => apiFetch<{ success: boolean }>(`/api/inbox/${id}/read`, { method: 'POST', body: JSON.stringify({ is_read }) }),
  /** The answer as text, and with its formatting. */
  replyToInboxMessage: (id: number, replyBody: string, replyHtml: string) => apiFetch<{ success: boolean; message: string }>(`/api/inbox/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ replyBody, replyHtml })
  }),
};
