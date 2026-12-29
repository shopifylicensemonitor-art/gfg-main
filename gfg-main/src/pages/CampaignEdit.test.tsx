import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Account, type CampaignForm, type CampaignReview } from '@/api';
import { Toaster } from '@/components/ui/toaster';
import '@/test/quickQueries';
import * as openMail from '@/lib/openMail';
import CampaignEdit from './CampaignEdit';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/api', () => ({
  api: Object.fromEntries([
    'getCampaignForm', 'getAccounts', 'getContactLists', 'getSettings', 'getContacts', 'saveCampaign', 'getCampaignReview', 'launchCampaign',
    'pauseCampaign', 'duplicateCampaign', 'verifyContactList', 'sendCampaignTest', 'getCurrentUser', 'getAIConfig', 'getTemplates', 'aiSubjects', 'aiGenerate',
  ].map((name) => [name, vi.fn()])),
}));
// The full list has over 400.
vi.mock('@/lib/schedule', async (real) => ({ ...(await real<object>()), timeZones: () => ['UTC', 'Africa/Lagos'] }));
const on = vi.mocked(api);

const mailbox = (id: number, email: string, more: Partial<Account> = {}) => ({ id, email, status: 'active', type: 'oauth', display_name: 'Ada', daily_sent: 3, today_limit: 40, min_gap_seconds: 60, max_gap_seconds: 180, ...more }) as Account;
const form = (more: Partial<CampaignForm> = {}): CampaignForm => ({
  id: 7, status: 'draft', editable: true, people: 120, samples: [{ email: 'maya@cafe.example', fields: { first_name: 'Maya', store_name: 'Harbor Café' } }],
  name: 'Shops, March', subject: 'Hello {{first_name}}', body_html: '<p>Hi {{first_name}}</p>', contact_list: 'Shops', sender_ids: null,
  start_time: '08:00', end_time: '18:00', time_zone: 'UTC', send_days: [1, 2, 3, 4, 5], send_order: 'series', content_mode: 'single', content_variations: null, steps: [], ...more,
});
const review = (more: Partial<CampaignReview> = {}): CampaignReview => ({
  people: 118, skipped: { unsubscribed: 2, invalid: 0, malformed: 0, duplicate: 0, total: 2 }, risky: 0, unchecked: 0, missing: [],
  senders: [{ id: 1, email: 'ada@brightlane.example', type: 'oauth' }], first_send_at: new Date().toISOString(), sending_days: 1, minutes: 200, problems: [], ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  on.getAccounts.mockResolvedValue([mailbox(1, 'ada@brightlane.example'), mailbox(2, 'hello@brightlane.example')]);
  on.getContactLists.mockResolvedValue([{ list_name: 'Shops', count: 120, valid: 120, risky: 0, invalid: 0, unchecked: 0 }, { list_name: 'Cafés', count: 60, valid: 0, risky: 0, invalid: 3, unchecked: 48 }]);
  on.getSettings.mockResolvedValue({ DAILY_LIMIT_DEFAULT: '40', SCHEDULER_ENABLED: 'true', TIME_ZONE: 'Africa/Lagos' });
  on.getContacts.mockResolvedValue([]);
  on.getCurrentUser.mockResolvedValue({ id: 1, email: 'ada@brightlane.example', name: 'Ada', role: 'user' });
  on.saveCampaign.mockImplementation(async (id, changes) => ({ success: true, id: id ?? 7, step_ids: changes.steps.map((s, i) => s.id ?? 21 + i) }));
  on.getCampaignReview.mockResolvedValue(review());
  on.getCampaignForm.mockResolvedValue(form());
});

function open(at: string) {
  const page = <CampaignEdit />;
  const router = createMemoryRouter([
    { path: '/campaigns/new', element: page },
    { path: '/campaigns/:id/edit', element: page },
    { path: '*', element: <p>Another page</p> },
  ], { initialEntries: ['/before', at], initialIndex: 1 });
  render(<><RouterProvider router={router} /><Toaster /></>);
  return { address: () => router.state.location.pathname + router.state.location.search, go: (to: string | number) => act(async () => { await router.navigate(to as string); }) };
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (name: string | RegExp) => { fireEvent.click(await button(name)); };
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
const heading = (name: string) => screen.findByRole('heading', { level: 2, name });

describe('writing a new campaign', () => {
  it('asks for a name, then saves it and gives it an address', async () => {
    const { address, go } = open('/campaigns/new');
    const name = await screen.findByLabelText('Name');
    await click('Next');
    expect(screen.getByRole('alert')).toHaveTextContent('Give the campaign a name first.');
    expect(name).toHaveFocus();
    expect(on.saveCampaign).not.toHaveBeenCalled();

    type(name, 'Cafés, May');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Cafés/ }));
    await click('Next');
    await heading('First email');
    expect(on.saveCampaign).toHaveBeenCalledWith(null, expect.objectContaining({ name: 'Cafés, May', contact_list: 'Cafés', time_zone: 'Africa/Lagos', sender_ids: null }));
    expect(address()).toBe('/campaigns/7/edit?step=email');

    type(screen.getByLabelText('Subject'), 'Bookings');
    await go(-1); // the phone's Back button
    await heading('Name and people');
    expect(address()).toBe('/campaigns/7/edit');
    expect(screen.getByLabelText('Name')).toHaveValue('Cafés, May');
    await go(1);
    expect(await screen.findByLabelText('Subject')).toHaveValue('Bookings');
    expect(on.getCampaignForm).not.toHaveBeenCalled(); // it never reloaded, so nothing typed was lost
  });

  it('starts afresh when another new campaign is opened, and keeps the first one as a draft', async () => {
    const { go } = open('/campaigns/new');
    type(await screen.findByLabelText('Name'), 'First');
    await go('/campaigns/new');
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    expect(on.saveCampaign).toHaveBeenCalledWith(null, expect.objectContaining({ name: 'First' }));
  });

  it('picks the only list there is, and says what to do without contacts or mailboxes', async () => {
    on.getContactLists.mockResolvedValue([{ list_name: 'Shops', count: 1, valid: 0, risky: 0, invalid: 0, unchecked: 0 }]);
    on.getAccounts.mockResolvedValue([]);
    open('/campaigns/new');
    expect(await screen.findByRole('radio', { name: /Shops/ })).toBeChecked();
    expect(screen.getByRole('link', { name: 'Connect a mailbox' })).toHaveAttribute('href', '/accounts');
  });
});

describe('writing a draft', () => {
  it('chooses mailboxes, always at least one', async () => {
    open('/campaigns/7/edit');
    fireEvent.click(await screen.findByRole('radio', { name: 'Only the ones I choose' }));
    const [ada, hello] = [screen.getByRole('checkbox', { name: /ada@/ }), screen.getByRole('checkbox', { name: /hello@/ })];
    expect(ada).toBeChecked();
    fireEvent.click(ada);
    expect(hello).toBeDisabled();
    await click('Save draft');
    await screen.findByText('Another page');
    expect(on.saveCampaign).toHaveBeenLastCalledWith(7, expect.objectContaining({ sender_ids: [2] }));
  });

  it('adds follow-ups with their wait, and brings a removed one back', async () => {
    open('/campaigns/7/edit?step=followups');
    await click('Add a follow-up');
    expect(screen.getByRole('button', { name: /Follow-up 1/, expanded: true })).toHaveTextContent('Day 4: not written yet');
    expect(screen.getByPlaceholderText('Re: Hello {{first_name}}')).toBeInTheDocument();

    const wait = screen.getByLabelText('Days to wait before follow-up 1');
    type(wait, '');
    expect(wait).toHaveValue(''); // free to type; it waits for a number
    type(wait, '7');
    expect(screen.getByRole('button', { name: /Follow-up 1/, expanded: true })).toHaveTextContent('Day 8');

    await click('Remove follow-up 1');
    expect(screen.queryByLabelText('Days to wait before follow-up 1')).not.toBeInTheDocument();
    await click('Undo');
    expect(screen.getByLabelText('Days to wait before follow-up 1')).toHaveValue('7');
  });

  it('writes several versions of the first email', async () => {
    open('/campaigns/7/edit?step=email');
    await click('Add another version');
    expect(screen.getByLabelText('Subject')).toHaveValue('Hello {{first_name}}');
    type(screen.getByLabelText('Subject'), 'Quick question');
    expect(screen.getByRole('button', { name: 'Remove version B' })).toBeInTheDocument();
    await click('Version A');
    expect(screen.getByLabelText('Subject')).toHaveValue('Hello {{first_name}}');
    await click('Save draft');
    await screen.findByText('Another page');
    expect(on.saveCampaign).toHaveBeenLastCalledWith(7, expect.objectContaining({
      content_mode: 'rotation', content_variations: [expect.objectContaining({ subject: 'Hello {{first_name}}' }), expect.objectContaining({ subject: 'Quick question' })],
    }));
  });

  it('chooses days, at least one, and says when it sends', async () => {
    on.getCampaignForm.mockResolvedValue(form({ send_days: [1, 2] }));
    open('/campaigns/7/edit?step=schedule');
    fireEvent.click(await button('Tuesday'));
    expect(screen.getByRole('button', { name: 'Monday' })).toBeDisabled();
    expect(screen.getByText(/^Sends between .* on Mon \(UTC\)\.$/)).toBeInTheDocument();
    expect(screen.getByText(/2 mailboxes send side by side, each about 1–3 minutes apart/)).toBeInTheDocument();
  });
});

describe('review and launch', () => {
  it('shows what is missing and takes you there', async () => {
    on.getCampaignReview.mockResolvedValue(review({ problems: [{ step: 'followups', message: 'Follow-up 1 is empty. Write it or remove it.' }] }));
    const { address } = open('/campaigns/7/edit?step=review');
    const missing = await screen.findByRole('region', { name: 'Before you can launch' });
    expect(await button(/^Launch/)).toBeDisabled();
    fireEvent.click(within(missing).getByRole('button', { name: /^Fix/ }));
    await heading('Follow-ups');
    expect(address()).toBe('/campaigns/7/edit?step=followups');
  });

  it('says who gets it, what to look at, and launches', async () => {
    on.getCampaignReview.mockResolvedValue(review({ unchecked: 48, missing: [{ field: 'first_name', people: 1, shows: 'info' }] }));
    on.launchCampaign.mockResolvedValue({ success: true, message: 'Going to 118 people, from 1 mailbox.' });
    const { address } = open('/campaigns/7/edit?step=review');
    await screen.findByText('118 people from Shops');
    expect(screen.getByText('Left out: 2 unsubscribed.')).toBeInTheDocument();
    const notes = screen.getByRole('region', { name: 'Worth a look' });
    expect(notes).toHaveTextContent('48 addresses haven’t been checked.');
    expect(notes).toHaveTextContent('1 person has no first name and will read “info”.');
    expect(notes).toHaveTextContent('First email: there’s no way to unsubscribe.');
    await click('Launch to 118 people');
    await screen.findByText('Another page');
    expect(on.launchCampaign).toHaveBeenCalledWith(7);
    expect(address()).toBe('/campaigns/7');
  });

  it('gives an example when several people have a value missing', async () => {
    on.getCampaignReview.mockResolvedValue(review({ missing: [{ field: 'first_name', people: 7, shows: 'maya' }, { field: 'city', people: 2, shows: '' }] }));
    open('/campaigns/7/edit?step=review');
    const notes = await screen.findByRole('region', { name: 'Worth a look' });
    expect(notes).toHaveTextContent('7 people have no first name and will read part of their address instead, like “maya”.');
    expect(notes).toHaveTextContent('2 people have no city and will read nothing there.');
  });

  it('shows why a launch was refused and stays', async () => {
    on.launchCampaign.mockRejectedValue(new Error('Connect a mailbox to send from.'));
    open('/campaigns/7/edit?step=review');
    await click('Launch to 118 people');
    expect(await screen.findByText('Connect a mailbox to send from.')).toBeInTheDocument();
    expect(await button('Launch to 118 people')).toBeEnabled();
  });

  it('sends you a test of what is on the screen', async () => {
    on.sendCampaignTest.mockResolvedValue({ success: true, message: '', to: 'ada@brightlane.example', from: 'ada@brightlane.example' });
    open('/campaigns/7/edit?step=email');
    type(await screen.findByLabelText('Subject'), 'Not saved yet');
    await click('Send a test');
    const sheet = await screen.findByRole('dialog');
    type(within(sheet).getByLabelText('Send the test to'), 'cy@friend.example');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Send test' }));
    expect(await screen.findByText('Test sent')).toBeInTheDocument();
    expect(on.sendCampaignTest).toHaveBeenCalledWith(7, { subject: 'Not saved yet', body_html: '<p>Hi {{first_name}}</p>', account_id: 1, to: 'cy@friend.example' });
  });

  it('opens the test in your own email app instead, when you choose that', async () => {
    const mail = vi.spyOn(openMail, 'openMail').mockImplementation(() => {});
    open('/campaigns/7/edit?step=email');
    type(await screen.findByLabelText('Subject'), 'Prices');
    await click('Send a test');
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('radio', { name: /In my email app/ }));
    type(within(sheet).getByLabelText('Send the test to'), 'cy@friend.example');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open in my email app' }));
    const link = decodeURIComponent(mail.mock.calls[0][0]);
    expect(link).toMatch(/^mailto:cy@friend\.example\?subject=\[Test\] Prices&body=Hi /);
    expect(link).not.toMatch(/<p>|\{\{/);
    expect(on.sendCampaignTest).not.toHaveBeenCalled();
  });
});

describe('a campaign that was launched', () => {
  it('changes a paused one only when you save', async () => {
    on.getCampaignForm.mockResolvedValue(form({ status: 'paused' }));
    const { address } = open('/campaigns/7/edit');
    type(await screen.findByLabelText('Name'), 'Shops, April');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Cafés/ })).not.toBeInTheDocument();
    for (const step of ['First email', 'Follow-ups', 'Schedule']) { await click('Next'); await heading(step); }
    expect(on.saveCampaign).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[1]); // there is no Review: its last step saves
    await screen.findByText('Another page');
    expect(on.saveCampaign).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'Shops, April' }));
    expect(address()).toBe('/campaigns/7');
  });

  it('keeps unsaved changes for when you come back', async () => {
    on.getCampaignForm.mockResolvedValue(form({ status: 'paused' }));
    const { go } = open('/campaigns/7/edit');
    type(await screen.findByLabelText('Name'), 'Shops, April');
    await go('/elsewhere');
    await click('Go back');
    expect(await screen.findByLabelText('Name')).toHaveValue('Shops, April');
    expect(screen.getByText(/These are your changes from before/)).toBeInTheDocument();
    await click('Discard');
    expect(screen.getByLabelText('Name')).toHaveValue('Shops, March');
    expect(on.saveCampaign).not.toHaveBeenCalled();
  });

  it('pauses a sending one first', async () => {
    on.getCampaignForm.mockResolvedValueOnce(form({ status: 'sending', editable: false })).mockResolvedValue(form({ status: 'paused' }));
    on.pauseCampaign.mockResolvedValue({ success: true });
    open('/campaigns/7/edit');
    await click('Pause and edit');
    expect(await screen.findByLabelText('Name')).toHaveValue('Shops, March');
    expect(on.pauseCampaign).toHaveBeenCalledWith(7);
  });

  it('duplicates a finished one', async () => {
    on.getCampaignForm.mockResolvedValueOnce(form({ status: 'completed', editable: false })).mockResolvedValue(form({ id: 9, name: 'Shops, March (copy)' }));
    on.duplicateCampaign.mockResolvedValue({ success: true, id: 9, name: 'Shops, March (copy)', people: 120 });
    const { address } = open('/campaigns/7/edit');
    await click('Duplicate');
    expect(await screen.findByLabelText('Name')).toHaveValue('Shops, March (copy)');
    expect(address()).toBe('/campaigns/9/edit');
  });
});
