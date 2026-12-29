import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Campaign, type CampaignSummary } from '@/api';
import { Toaster } from '@/components/ui/toaster';
import '@/test/quickQueries';
import CampaignDetail from './CampaignDetail';
import Campaigns from './Campaigns';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/api', () => ({
  api: Object.fromEntries([
    'getCampaigns', 'getSettings', 'pauseCampaign', 'resumeCampaign', 'duplicateCampaign', 'deleteCampaign', 'retryProcessing', 'retryAll',
    'getCampaignSummary', 'getCampaignPeople', 'getCampaignPerson', 'getCampaignActivity', 'previewCampaign', 'updateCampaignRecipientStatus', 'getPreferences',
  ].map((name) => [name, vi.fn()])),
}));
const on = vi.mocked(api);

const campaign = (id: number, name: string, more: Partial<Campaign> = {}): Campaign => ({
  id, name, status: 'sending', contact_list: 'Shops', created_at: null, people: 200, reached: 50, sent: 60, waiting: 140, failed: 0, replied: 4, opened: 0, clicked: 0,
  follow_ups: 2, versions: 1, next_send_at: new Date(Date.now() + 5 * 60_000).toISOString(), blocked: null, stuck: false, ...more,
});
const nothingNext = { next_send_at: null };
const summary = (more: Partial<CampaignSummary> = {}): CampaignSummary => ({
  campaign: { id: 1, name: 'Spring', status: 'sending', contact_list: 'Shops', total_contacts: 200, created_at: null, start_time: '08:00', end_time: '18:00', time_zone: 'UTC', send_days: [1, 2, 3, 4, 5], send_order: 'series', versions: 1 },
  senders: [{ id: 1, email: 'ada@brightlane.example', type: 'oauth', status: 'active', problem: null, daily_sent: 12, today_limit: 40 }],
  steps: [
    { step_number: 1, subject: 'Hello', delay_seconds: null, sent: 50, waiting: 148, failed: 2, opened: 9, clicked: 1, replied: 4 },
    { step_number: 2, subject: '', delay_seconds: 3 * 86400, sent: 10, waiting: 30, failed: 0, opened: 0, clicked: 0, replied: 0 },
  ],
  totals: { people: 200, sent: 60, waiting: 178, failed: 2, opened: 9, clicked: 1, replied: 4, unsubscribed: 1 },
  failures: [{ reason: 'This address doesn’t exist.', people: 2 }],
  next_send_at: null, blocked: null, stuck: false, ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  on.getSettings.mockResolvedValue({ DAILY_LIMIT_DEFAULT: '40', SCHEDULER_ENABLED: 'true' });
  on.getPreferences.mockResolvedValue({});
  on.getCampaigns.mockResolvedValue([
    campaign(1, 'Spring'),
    campaign(2, 'Cafés', { status: 'paused', ...nothingNext }),
    campaign(3, 'Gyms', { status: 'draft', contact_list: '', people: 0, reached: 0, waiting: 0, replied: 0, follow_ups: 0, ...nothingNext }),
    campaign(4, 'Winter', { status: 'completed', reached: 200, waiting: 0, failed: 3, ...nothingNext }),
  ]);
  on.getCampaignSummary.mockResolvedValue(summary());
});

function open(at: string) {
  const router = createMemoryRouter([
    { path: '/campaigns', element: <Campaigns /> },
    { path: '/campaigns/:id', element: <CampaignDetail /> },
    { path: '*', element: <p>Another page</p> },
  ], { initialEntries: [at] });
  render(<><RouterProvider router={router} /><Toaster /></>);
  return () => router.state.location.pathname + router.state.location.search;
}
/** The table; phones show the same campaigns as cards, which jsdom can't hide. */
const table = async () => within(await screen.findByRole('table'));
const openMenu = async (name: string) => { fireEvent.keyDown((await table()).getByRole('button', { name }), { key: 'Enter' }); };

describe('the campaign list', () => {
  it('shows each campaign with its numbers and its one main button', async () => {
    open('/campaigns');
    const rows = (await table()).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows[0]).toMatch(/Spring.*Shops, 2 follow-ups.*Sending.*Next email in 5 min.*50 of 200 emailed.*Pause/);
    expect(rows[1]).toMatch(/Cafés.*Paused.*Resume/);
    expect(rows[2]).toMatch(/Gyms.*No contacts chosen yet.*Draft.*Not launched.*Launch/);
    expect(rows[3]).toMatch(/Winter.*Completed.*200 of 200 emailed.*3 failed.*Duplicate$/);
  });

  it('filters, and the address remembers it', async () => {
    const address = open('/campaigns');
    fireEvent.click(await screen.findByRole('button', { name: /^Paused/ }));
    expect((await table()).getAllByRole('row')).toHaveLength(2);
    expect(address()).toBe('/campaigns?status=paused');
  });

  it('pauses from the list and says so', async () => {
    on.pauseCampaign.mockResolvedValue({ success: true });
    open('/campaigns');
    fireEvent.click((await table()).getByRole('button', { name: 'Pause Spring' }));
    expect(await screen.findByText('Spring paused')).toBeInTheDocument();
    expect(on.getCampaigns).toHaveBeenCalledTimes(2);
  });

  it('opens a draft where you write it', async () => {
    const address = open('/campaigns');
    fireEvent.click((await table()).getByRole('button', { name: 'Launch Gyms' }));
    await waitFor(() => expect(address()).toBe('/campaigns/3/edit?step=review'));
  });

  it('asks before deleting', async () => {
    on.deleteCampaign.mockResolvedValue({ success: true });
    open('/campaigns');
    await openMenu('More actions for Spring');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const sheet = await screen.findByRole('dialog', { name: 'Delete “Spring”?' });
    expect(sheet).toHaveTextContent('140 waiting emails won’t go out');
    expect(on.deleteCampaign).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete campaign' }));
    await waitFor(() => expect(on.deleteCampaign).toHaveBeenCalledWith(1));
  });

  it.each([['/campaigns?new=1', '/campaigns/new'], ['/campaigns?open=4', '/campaigns/4']])('sends the old address %s to %s', async (from, to) => {
    const address = open(from);
    await waitFor(() => expect(address()).toBe(to));
  });

  it('says what holds a campaign up', async () => {
    on.getCampaigns.mockResolvedValue([campaign(1, 'Spring', { next_send_at: null, blocked: 'signin' })]);
    open('/campaigns');
    expect((await table()).getByText('Waiting: its mailbox needs you to sign in again')).toBeInTheDocument();
  });

  it('invites you to start when there is nothing yet', async () => {
    on.getCampaigns.mockResolvedValue([]);
    open('/campaigns');
    expect(await screen.findByText('No campaigns yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New campaign' })).toHaveAttribute('href', '/campaigns/new');
  });
});

describe('one campaign', () => {
  it('shows how each email does and why some failed', async () => {
    open('/campaigns/1');
    const emails = within(await screen.findByRole('region', { name: 'Each email' }));
    expect(emails.getByText('50 sent')).toBeInTheDocument();
    expect(emails.getByText('In the same conversation, 3 days later')).toBeInTheDocument();
    expect(screen.getByText('This address doesn’t exist.')).toBeInTheDocument();
    expect(screen.queryByText('Emails opened')).not.toBeInTheDocument(); // off until you turn it on for the Dashboard
  });

  it('puts failed emails back in line', async () => {
    on.retryAll.mockResolvedValue({ requeued: 2, success: true, processing_started: true, processing_error: null, sent: 0, failed: 0, send_error: null, waiting: 180 });
    open('/campaigns/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry failed' }));
    expect(await screen.findByText('2 emails back in line')).toBeInTheDocument();
  });

  it('lists its people, opens one, and unsubscribes them only after asking', async () => {
    const person = { email: 'maya@cafe.example', name: 'Maya', state: 'sent' as const, step: 1, at: new Date().toISOString(), error: null };
    on.getCampaignPeople.mockResolvedValue({ counts: { all: 200, waiting: 148, sent: 45, replied: 4, failed: 2, unsubscribed: 1 }, total: 1, rows: [person] });
    on.getCampaignPerson.mockResolvedValue({ ...person, emails: [{ id: 5, step: 1, status: 'sent', at: person.at, sender: 'ada@brightlane.example', subject: 'Hello Maya', body_html: '<p>Hi Maya</p>', error: null, opened: false, clicked: false }] });
    on.updateCampaignRecipientStatus.mockResolvedValue({ success: true });
    const address = open('/campaigns/1');
    fireEvent.click(await screen.findByRole('button', { name: /^Failed/ }));
    expect(address()).toBe('/campaigns/1?tab=recipients&status=failed');
    expect(on.getCampaignPeople).toHaveBeenLastCalledWith(1, { q: '', status: 'failed', limit: 50, offset: 0 });

    fireEvent.click(await screen.findByRole('button', { name: 'Maya' }));
    fireEvent.click(await screen.findByRole('button', { name: /First email/ }));
    expect(screen.getByText('Hello Maya')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    const ask = await screen.findByRole('dialog', { name: 'Unsubscribe maya@cafe.example?' });
    expect(on.updateCampaignRecipientStatus).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole('button', { name: 'Unsubscribe' }));
    await waitFor(() => expect(on.updateCampaignRecipientStatus).toHaveBeenCalledWith(1, 'maya@cafe.example', 'unsubscribed'));
  });

  it('shows what happened, with a way to older events', async () => {
    const event = (id: number) => ({ id, email: `p${id}@shop.example`, status: 'sent', sender: 'ada@brightlane.example', at: new Date().toISOString(), reason: null, retry_at: null });
    on.getCampaignActivity.mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => event(100 - i))).mockResolvedValueOnce([event(50)]);
    open('/campaigns/1?tab=activity');
    fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(await screen.findByText('p50@shop.example')).toBeInTheDocument();
    expect(on.getCampaignActivity).toHaveBeenLastCalledWith(1, 51, 50);
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
  });

  it('sends a draft back to where it is written', async () => {
    on.getCampaignSummary.mockResolvedValue(summary({ campaign: { ...summary().campaign, status: 'draft' } }));
    open('/campaigns/1');
    expect(await screen.findByRole('link', { name: 'Continue writing' })).toHaveAttribute('href', '/campaigns/1/edit');
  });
});
