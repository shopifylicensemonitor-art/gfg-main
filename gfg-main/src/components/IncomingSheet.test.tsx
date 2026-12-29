import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { api, type Account } from '@/api';
import { IncomingSheet } from './IncomingSheet';

const account = { id: 7, email: 'me@shop.example', type: 'smtp', status: 'active', receives: false } as Account;
beforeEach(() => vi.restoreAllMocks());

test('saves the server that was typed, with port 993 unless changed', async () => {
  const save = vi.spyOn(api, 'saveIncoming').mockResolvedValue({ success: true });
  const onClose = vi.fn();
  render(<IncomingSheet account={account} onClose={onClose} onSaved={() => {}} />);
  expect(screen.queryByText('Stop reading replies')).toBeNull();
  fireEvent.change(screen.getByLabelText('Incoming server'), { target: { value: ' imap.shop.example ' } });
  fireEvent.click(screen.getByText('Check and save'));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(7, { host: 'imap.shop.example', port: 993, user: '', pass: '' });
});

test('a refused password is said, and what was typed stays when the list refreshes', async () => {
  vi.spyOn(api, 'saveIncoming').mockRejectedValue(new Error('The incoming server refused the username or password.'));
  const { rerender } = render(<IncomingSheet account={account} onClose={() => {}} onSaved={() => {}} />);
  fireEvent.change(screen.getByLabelText('Incoming server'), { target: { value: 'imap.shop.example' } });
  fireEvent.click(screen.getByText('Check and save'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/refused/);
  rerender(<IncomingSheet account={{ ...account }} onClose={() => {}} onSaved={() => {}} />);
  expect((screen.getByLabelText('Incoming server') as HTMLInputElement).value).toBe('imap.shop.example');
});

test('reading replies can be stopped', async () => {
  const save = vi.spyOn(api, 'saveIncoming').mockResolvedValue({ success: true });
  render(<IncomingSheet account={{ ...account, receives: true, imap_host: 'imap.shop.example', imap_port: 993 }} onClose={() => {}} onSaved={() => {}} />);
  fireEvent.click(screen.getByText('Stop reading replies'));
  await waitFor(() => expect(save).toHaveBeenCalledWith(7, { host: '' }));
});
