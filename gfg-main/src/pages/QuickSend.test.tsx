import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Account } from '@/api';
import { newDraft, savedDraft, type QuickDraft } from '@/components/quicksend/draft';
import { Toaster } from '@/components/ui/toaster';
import { openMail } from '@/lib/openMail';
import '@/test/quickQueries';
import QuickSend from './QuickSend';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/openMail', async (real) => ({ ...(await real<object>()), openMail: vi.fn() }));
vi.mock('@/lib/chime', () => ({ playChime: vi.fn(), stopChime: vi.fn() }));
const goals = vi.hoisted(() => ({ now: { goal: null as number | null, every: 0, before: 0, after: 0, exact: true, quiet: 0, tone: 'classic' as const } }));
vi.mock('@/hooks/useGoals', () => ({ useGoals: () => goals.now }));
vi.mock('@/api', () => ({
  api: Object.fromEntries([
    'getAccounts', 'getContactLists', 'getSettings', 'getContacts', 'getDeviceState', 'saveDeviceState', 'reviewQuickSend', 'quickSend', 'sendQuickTest',
    'getCurrentUser', 'getAIConfig', 'getTemplates', 'createTemplate', 'importBulkContacts', 'setPreference', 'getPreferences',
  ].map((name) => [name, vi.fn()])),
}));
const on = vi.mocked(api);
const opened = vi.mocked(openMail);

const mailbox = (id: number, email: string, more: Partial<Account> = {}) => ({ id, email, status: 'active', type: 'oauth', display_name: 'Ada', daily_sent: 3, today_limit: 40, ...more }) as Account;
const person = (email: string, first_name?: string) => ({ email, ok: true, fields: first_name ? { first_name } : {} });
const saved = (more: Partial<QuickDraft> = {}) => savedDraft({
  ...newDraft(), text: 'x', people: [person('maya@cafe.example', 'Maya'), person('tom@gym.example', 'Tom'), person('lena@door.example')],
  subject: 'Hello {{first_name}}', body_html: '<p>Hi {{first_name}}, from {{brand}}</p>', ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  goals.now = { ...goals.now, goal: null };
  on.getAccounts.mockResolvedValue([mailbox(1, 'ada@brightlane.example'), mailbox(2, 'hello@brightlane.example')]);
  on.getContactLists.mockResolvedValue([{ list_name: 'Shops', count: 2, valid: 0, risky: 0, invalid: 0, unchecked: 0 }, { list_name: 'Everyone', count: 12_000, valid: 0, risky: 0, invalid: 0, unchecked: 0 }]);
  on.getSettings.mockResolvedValue({ DAILY_LIMIT_DEFAULT: '40', SCHEDULER_ENABLED: 'true', TIME_ZONE: 'Africa/Lagos' });
  on.getDeviceState.mockResolvedValue(null);
  on.saveDeviceState.mockResolvedValue({ success: true });
  on.setPreference.mockResolvedValue({ success: true });
  on.getCurrentUser.mockResolvedValue({ id: 1, email: 'ada@brightlane.example', name: 'Ada', role: 'user' });
  on.reviewQuickSend.mockImplementation(async ({ recipients }) => ({
    emails: recipients.map((r) => r.email), people: recipients.length, skipped: { unsubscribed: 0, invalid: 0, malformed: 0, duplicate: 0, total: 0 }, risky: 0, unchecked: 0,
    missing: [], senders: [{ id: 1, email: 'ada@brightlane.example', type: 'oauth' }], first_send_at: new Date().toISOString(), sending_days: 1, minutes: 3, problems: [],
  }));
  on.quickSend.mockResolvedValue({ success: true, message: 'Going to 3 people, from 2 mailboxes.', campaign_id: 9, processing_started: true });
});

function open(at = '/send') {
  const router = createMemoryRouter([{ path: '/send', element: <QuickSend /> }, { path: '*', element: <p>Another page</p> }], { initialEntries: [at] });
  render(<><RouterProvider router={router} /><Toaster /></>);
  return { address: () => router.state.location.pathname + router.state.location.search };
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (name: string | RegExp) => { fireEvent.click(await button(name)); };
const ready = async (name: string | RegExp) => { const b = await button(name); await waitFor(() => expect(b).toBeEnabled()); return b; };

describe('who gets it', () => {
  it('reads what you paste, and goes on only with someone to send to', async () => {
    const { address } = open();
    const box = await screen.findByLabelText('Email addresses');
    await click('Next');
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one email address.');
    fireEvent.change(box, { target: { value: 'Maya <maya@cafe.example>\nMAYA@cafe.example\ntom@gym' } });
    expect(screen.getByText('1 person')).toBeInTheDocument();
    expect(screen.getByText('Left out: 1 broken address and 1 duplicate')).toBeInTheDocument();
    await click('Next');
    expect(await screen.findByLabelText('Subject')).toBeInTheDocument();
    expect(address()).toBe('/send?step=message');
    expect(on.saveDeviceState).toHaveBeenCalled();
  });

  it('lets you say what the columns of a file are', async () => {
    open();
    await click('Upload a file');
    const file = new File(['Mail,Who,Town\nmaya@cafe.example,Maya,Lagos'], 'shops.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => 'Mail,Who,Town\nmaya@cafe.example,Maya,Lagos' });
    fireEvent.change(screen.getByLabelText('Choose a file'), { target: { files: [file] } });
    const sheet = await screen.findByRole('dialog', { name: 'Check the columns' });
    fireEvent.change(within(sheet).getByLabelText(/^Who/), { target: { value: 'first_name' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Use these columns' }));
    await click('Next');
    expect(await button('Insert town')).toBeInTheDocument();
    await waitFor(() => expect(on.saveDeviceState.mock.lastCall![1]).toMatchObject({ draft: { people: [{ fields: { first_name: 'Maya', town: 'Lagos' } }] } }));
  });

  it('loads a long saved list in parts', async () => {
    on.getContacts.mockResolvedValue([{ email: 'maya@cafe.example', fields: { first_name: 'Maya' } }] as never);
    open();
    await click('Saved list');
    fireEvent.click(await screen.findByRole('radio', { name: /Everyone/ }));
    const part = await screen.findByLabelText('Which part of it');
    fireEvent.change(part, { target: { value: '2' } });
    await waitFor(() => expect(on.getContacts).toHaveBeenLastCalledWith('Everyone', 5000, 10_000));
    await waitFor(() => expect(screen.getByLabelText('Which part of it')).toHaveValue('2'));
  });

  it('opens what the old page saved', async () => {
    on.getDeviceState.mockResolvedValue({ emailText: 'maya@cafe.example\ntom@gym.example', subject: 'Hi', body: 'One\n\nTwo', cc: 'c@x.com', ccRoutingMode: 'normal' });
    open('/send?step=message');
    expect(await screen.findByLabelText('Subject')).toHaveValue('Hi');
  });
});

describe('sending from Peak Xender', () => {
  it('sends to everyone who can get it, then clears the draft', async () => {
    on.getDeviceState.mockResolvedValue(saved());
    const { address } = open('/send?step=send');
    fireEvent.click(await ready('Send to 3 people'));
    await waitFor(() => expect(address()).toBe('/campaigns/9'));
    expect(on.quickSend).toHaveBeenCalledTimes(1);
    expect(on.quickSend.mock.lastCall![0]).toMatchObject({ subject: 'Hello {{first_name}}', sender_ids: null, time_zone: 'Africa/Lagos', recipients: [{ email: 'maya@cafe.example', first_name: 'Maya' }, {}, {}] });
    await waitFor(() => expect(on.saveDeviceState.mock.lastCall![1]).toMatchObject({ draft: { people: [], subject: '' } }));
  });

  it('says when the chosen mailbox can’t send, and doesn’t send', async () => {
    on.getAccounts.mockResolvedValue([mailbox(1, 'ada@brightlane.example', { status: 'paused' }), mailbox(2, 'hello@brightlane.example')]);
    on.getDeviceState.mockResolvedValue(saved({ sender_ids: [1] }));
    const review = await on.reviewQuickSend({ subject: '', body_html: '', recipients: [{ email: 'maya@cafe.example' }] });
    on.reviewQuickSend.mockResolvedValue({ ...review, problems: [{ step: 'basics', message: 'The mailboxes you chose can’t send right now.' }] });
    open('/send?step=send');
    expect(await screen.findByText('The mailboxes you chose can’t send right now.')).toBeInTheDocument();
    expect(await button('Send to 1 person')).toBeDisabled();
    expect(on.reviewQuickSend.mock.lastCall![0].sender_ids).toEqual([1]);
  });

  it('leaves out people already opened in the mail app', async () => {
    localStorage.setItem('bulk-email-sent-status', 'default:tom@gym.example');
    on.getDeviceState.mockResolvedValue(saved());
    open('/send?step=send');
    await ready('Send to 2 people');
    fireEvent.click(screen.getByRole('checkbox', { name: /Also send to the 1 person/ }));
    await ready('Send to 3 people');
  });
});

describe('an email without a subject or a message', () => {
  it.each([['subject', { subject: '' }], ['message', { body_html: '' }]])('goes out without a %s, and says so first', async (what, gap) => {
    on.getDeviceState.mockResolvedValue(saved(gap));
    open('/send?step=send');
    await ready('Send to 3 people');
    expect(screen.getByText(new RegExp(`This email has no ${what}`))).toBeInTheDocument();
  });

  it('needs one of the two', async () => {
    on.getDeviceState.mockResolvedValue(saved({ subject: '', body_html: '' }));
    open('/send?step=send');
    expect(await screen.findByText('Write a subject or a message.')).toBeInTheDocument();
  });
});

describe('opening in my email app', () => {
  it('opens one after the other, written for each person', async () => {
    on.getDeviceState.mockResolvedValue(saved({ way: 'mail', mail: { ...newDraft().mail, brand: 'Brightlane' } }));
    open('/send?step=send');
    fireEvent.click(await ready('Open the first one'));
    expect(opened).toHaveBeenLastCalledWith('mailto:maya@cafe.example?subject=Hello%20Maya&body=Hi%20Maya%2C%20from%20Brightlane');
    expect(screen.getByText('2 left to send')).toBeInTheDocument();
    // Sent ones leave the list, and can be put back.
    expect(screen.queryByText('maya@cafe.example')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Sent 1/ }));
    expect(within(screen.getByRole('region', { name: 'Sent' })).getByText('maya@cafe.example')).toBeInTheDocument();
    fireEvent.click(await ready('Open the next one'));
    expect(opened.mock.lastCall![0]).toMatch(/^mailto:tom@gym/);
    fireEvent.click(await ready('Open the email to lena@door.example'));
    expect(await button('All sent')).toBeDisabled();
    expect(JSON.parse(localStorage.getItem('peakx-outreach-logs')!)).toHaveLength(3);
    expect(on.quickSend).not.toHaveBeenCalled();
  });

  it('takes it back when the mail app didn’t open', async () => {
    on.getDeviceState.mockResolvedValue(saved({ way: 'mail' }));
    open('/send?step=send');
    const first = await ready('Open the first one');
    vi.useFakeTimers();
    try {
      fireEvent.click(first);
      act(() => { vi.advanceTimersByTime(3100); });
    } finally {
      vi.useRealTimers();
    }
    await click('It didn’t');
    expect(await screen.findByText('3 left to send')).toBeInTheDocument();
  });

  it('opens the next one when you come back, and takes it back if the browser stops it', async () => {
    on.getDeviceState.mockResolvedValue(saved({ way: 'mail' }));
    open('/send?step=send');
    const first = await ready('Open the first one');
    fireEvent.click(screen.getByRole('checkbox', { name: /Open the next one when I come back/ }));
    vi.useFakeTimers();
    try {
      fireEvent.click(first);
      act(() => { window.dispatchEvent(new Event('blur')); });
      act(() => { window.dispatchEvent(new Event('focus')); vi.advanceTimersByTime(900); });
      expect(opened).toHaveBeenCalledTimes(2);
      expect(opened.mock.lastCall![0]).toMatch(/^mailto:tom@gym/);
      act(() => { vi.advanceTimersByTime(3100); });
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByText('2 left to send')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Open the next one when I come back/ })).not.toBeChecked();
  });

  it('writes one email for a group, hidden from each other, and stops at the goal', async () => {
    goals.now = { ...goals.now, goal: 2 };
    on.getDeviceState.mockResolvedValue(saved({ way: 'mail', mail: { ...newDraft().mail, grouped: true, size: 20 } }));
    open('/send?step=send');
    fireEvent.click(await ready('Open the next 2'));
    expect(opened).toHaveBeenLastCalledWith('mailto:?bcc=maya@cafe.example,tom@gym.example&subject=Hello%20there&body=Hi%20there%2C%20from');
    expect(await button('Goal reached for today')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Today: 2 of 2' })).toBeInTheDocument();
  });
});
