import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type InboxMessage, type InboxMessageDetail } from '@/api';
import { Toaster } from '@/components/ui/toaster';
import '@/test/quickQueries';
import Inbox from './Inbox';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/api', () => ({
  api: Object.fromEntries(['getInboxMessages', 'getInboxSummary', 'getInboxMessage', 'markInboxRead', 'replyToInboxMessage', 'syncInbox', 'addSuppressions', 'getAIConfig', 'aiReplyDraft'].map((name) => [name, vi.fn()])),
}));
const on = vi.mocked(api);

const row = (id: number, more: Partial<InboxMessage> = {}): InboxMessage => ({
  id, account_id: 1, account_email: 'ada@brightlane.example', sender_email: `p${id}@shop.example`, subject: 'Re: Hello', snippet: 'Yes, tell me more', sentiment: 'neutral', is_read: 1, created_at: new Date().toISOString(), replied_at: null, ...more,
});
const maya = row(1, { sender_email: 'maya@cafe.example', contact_fields: { first_name: 'Maya', city: 'Lagos' }, sentiment: 'hot_lead', is_read: 0 });
const full = (more: Partial<InboxMessageDetail> = {}): InboxMessageDetail => ({
  ...maya, text: 'Yes, tell me more\nhttps://cafe.example/menu.', quoted: 'On Monday Ada wrote:\n> Hello', reply_text: null, reply_from: 'ada@brightlane.example', reply_problem: null, campaign: { id: 4, name: 'Spring' }, do_not_contact: false, ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  window.scrollTo = vi.fn() as never;
  Element.prototype.scrollIntoView = vi.fn();
  on.getInboxMessages.mockResolvedValue([maya, row(2)]);
  on.getInboxSummary.mockResolvedValue({ all: 2, unread: 1, kinds: { hot_lead: 1, neutral: 1 }, can_receive: true });
  on.getInboxMessage.mockResolvedValue(full());
  on.markInboxRead.mockResolvedValue({ success: true });
  on.replyToInboxMessage.mockResolvedValue({ success: true, message: '' });
});

function open(at = '/inbox') {
  const router = createMemoryRouter([{ path: '/inbox/:id?', element: <Inbox /> }, { path: '*', element: <p>Another page</p> }], { initialEntries: [at] });
  render(<><RouterProvider router={router} /><Toaster /></>);
  return { address: () => router.state.location.pathname + router.state.location.search };
}
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));

describe('the list', () => {
  it('filters, searches, and keeps both when you open a reply and come back', async () => {
    const { address } = open();
    await click(/^Interested/);
    await waitFor(() => expect(on.getInboxMessages).toHaveBeenLastCalledWith(expect.objectContaining({ sentiment: 'hot_lead', unread: false })));
    fireEvent.change(screen.getByLabelText('Search replies'), { target: { value: 'maya' } });
    await waitFor(() => expect(address()).toBe('/inbox?show=hot_lead&q=maya'));
    await waitFor(() => expect(screen.getByRole('link', { name: /Maya/ })).toHaveAttribute('href', '/inbox/1?show=hot_lead&q=maya'));
    fireEvent.click(screen.getByRole('link', { name: /Maya/ }));
    expect(address()).toBe('/inbox/1?show=hot_lead&q=maya');
    await waitFor(() => expect(on.markInboxRead).toHaveBeenCalledWith(1));
    fireEvent.click(await screen.findByRole('link', { name: 'Back to all replies' }));
    expect(address()).toBe('/inbox?show=hot_lead&q=maya');
  });

  it('says what to do when there are none', async () => {
    on.getInboxMessages.mockResolvedValue([]);
    on.getInboxSummary.mockResolvedValue({ all: 0, unread: 0, kinds: {}, can_receive: false });
    open();
    expect(await screen.findByText('Connect a mailbox to see replies')).toBeInTheDocument();
  });

  it('checks for new replies and says which mailbox failed', async () => {
    on.syncInbox.mockResolvedValueOnce({ success: true, message: '', newMessages: 2, failures: [] }).mockResolvedValueOnce({ success: false, message: '', newMessages: 0, failures: [{ account: 'ada@brightlane.example', error: 'Reconnect it.' }] });
    open();
    await click('Check now');
    expect(await screen.findByText('2 new replies')).toBeInTheDocument();
    await click('Check now');
    expect(await screen.findByText('ada@brightlane.example: Reconnect it.')).toBeInTheDocument();
  });
});

describe('one reply', () => {
  it('shows their words, folds the rest, and sends your answer once', async () => {
    open('/inbox/1');
    expect(await screen.findByRole('link', { name: 'https://cafe.example/menu' })).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.queryByText(/On Monday Ada wrote/)).not.toBeInTheDocument();
    await click('Earlier emails');
    expect(screen.getByText(/On Monday Ada wrote/)).toBeInTheDocument();
    await click('About them');
    expect(screen.getByText('Lagos')).toBeInTheDocument();

    await click('Answer');
    const send = await screen.findByRole('button', { name: 'Send answer' });
    expect(send).toBeDisabled();
    const box = screen.getByRole('textbox', { name: 'Your answer' });
    box.innerHTML = '<p>Hi <b>Maya</b></p>';
    fireEvent.input(box);
    expect(sessionStorage.getItem('inbox-reply-1')).toBe('<p>Hi <b>Maya</b></p>');
    on.getInboxMessage.mockResolvedValue(full({ replied_at: new Date().toISOString(), reply_text: 'Hi Maya' }));
    fireEvent.click(send);
    fireEvent.click(send);
    expect(await screen.findByRole('button', { name: 'Answer again' })).toBeInTheDocument();
    expect(on.replyToInboxMessage.mock.calls).toEqual([[1, 'Hi Maya', '<p>Hi <b>Maya</b></p>']]);
    expect(sessionStorage.getItem('inbox-reply-1')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Your answer' })).getByText('Hi Maya')).toBeInTheDocument();
  });

  it('keeps what you wrote when it can’t be sent', async () => {
    on.replyToInboxMessage.mockRejectedValue(new Error('No connection'));
    sessionStorage.setItem('inbox-reply-1', 'Hi again');
    open('/inbox/1');
    await click('Send answer');
    expect(await screen.findByText('No connection')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveTextContent('Hi again');
  });

  it('says why you can’t answer from a paused mailbox', async () => {
    on.getInboxMessage.mockResolvedValue(full({ reply_problem: 'ada@brightlane.example can’t send right now.' }));
    open('/inbox/1');
    expect(await screen.findByRole('alert')).toHaveTextContent('can’t send right now');
    expect(screen.queryByRole('button', { name: 'Answer' })).not.toBeInTheDocument();
  });

  it('stops emailing someone who asks, after you confirm', async () => {
    on.getInboxMessage.mockResolvedValue(full({ sentiment: 'unsubscribe' }));
    on.addSuppressions.mockResolvedValue({ success: true, added: 1, skipped_invalid: 0 });
    open('/inbox/1');
    await click('Don’t email them again');
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Don’t email them again' }));
    await waitFor(() => expect(on.addSuppressions).toHaveBeenCalledWith(['maya@cafe.example']));
  });

  it('drafts with AI, or asks for a key first', async () => {
    on.getAIConfig.mockResolvedValueOnce({ configured: false } as never).mockResolvedValueOnce({ configured: true } as never);
    on.aiReplyDraft.mockResolvedValue({ success: true, replyDraft: 'Here you go' });
    open('/inbox/1');
    await click('Draft with AI');
    const sheet = await screen.findByRole('dialog', { name: 'Connect an AI key first' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await click('Draft with AI');
    expect(await screen.findByRole('textbox', { name: 'Your answer' })).toHaveTextContent('Here you go');
  });
});
