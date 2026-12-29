import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type ContactPerson } from '@/api';
import { Toaster } from '@/components/ui/toaster';
import '@/test/quickQueries';
import Contacts from './Contacts';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/api', () => ({
  api: Object.fromEntries(['getContactLists', 'getSuppressions', 'addSuppressions', 'removeSuppression', 'getListPeople', 'getContactHistory', 'importBulkContacts', 'verifyContactList', 'removeContacts', 'deleteContactList'].map((name) => [name, vi.fn()])),
}));
const on = vi.mocked(api);

const person = (id: number, more: Partial<ContactPerson> = {}): ContactPerson => ({ id, email: `p${id}@shop.example`, fields: {}, verify_status: null, verify_reason: null, do_not_contact: false, ...more });
const maya = person(1, { email: 'maya@cafe.example', fields: { first_name: 'Maya', store_name: 'Harbor Café' }, verify_status: 'valid' });

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn() as never;
  on.getContactLists.mockResolvedValue([{ list_name: 'Shops', count: 3, valid: 1, risky: 0, invalid: 1, unchecked: 1 }]);
  on.getSuppressions.mockResolvedValue({ items: [{ email: 'gone@shop.example', source: 'unsubscribe', created_at: new Date().toISOString() }], total: 1 });
  on.getListPeople.mockResolvedValue({ items: [maya, person(2), person(3, { verify_status: 'invalid' })], total: 3 });
  on.getContactHistory.mockResolvedValue({ sends: [], replies: [{ id: 9, subject: 'Re', text: 'Tell me more', created_at: new Date().toISOString() }] });
  on.importBulkContacts.mockResolvedValue({ success: true, added: 2, skipped: 0, total: 2 });
  on.removeContacts.mockResolvedValue({ success: true, removed: 1 });
  on.addSuppressions.mockResolvedValue({ success: true, added: 1, skipped_invalid: 0 });
  on.removeSuppression.mockResolvedValue({ success: true });
});

function open(at = '/contacts') {
  const router = createMemoryRouter([{ path: '/contacts', element: <Contacts /> }, { path: '*', element: <p>Another page</p> }], { initialEntries: [at] });
  render(<><RouterProvider router={router} /><Toaster /></>);
  return { address: () => router.state.location.pathname + router.state.location.search };
}
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const inSheet = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));

describe('adding people', () => {
  it('reads pasted addresses, makes a new list and opens it', async () => {
    const { address } = open('/contacts?import=1');
    const sheet = await inSheet('Add people');
    fireEvent.click(sheet.getByRole('button', { name: 'Paste' }));
    fireEvent.change(sheet.getByLabelText('Email addresses'), { target: { value: 'Tom <tom@x.example>\nann@y.example\nann@y.example' } });
    expect(sheet.getByRole('status')).toHaveTextContent('2 people foundLeft out: 1 duplicate');
    await waitFor(() => expect(sheet.getByLabelText('Which list')).toBeInTheDocument());
    fireEvent.change(sheet.getByLabelText('Which list'), { target: { value: '\u0000new' } });
    fireEvent.change(sheet.getByLabelText('Name of the new list'), { target: { value: 'Cafés & bars' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Add 2 people' }));
    await waitFor(() => expect(address()).toBe('/contacts?list=Caf%C3%A9s%20%26%20bars'));
    expect(on.importBulkContacts).toHaveBeenCalledWith('Cafés & bars', [{ email: 'tom@x.example', fields: { first_name: 'Tom' } }, { email: 'ann@y.example', fields: {} }]);
  });

  it('says so when one person is already on the list, and keeps what was typed', async () => {
    on.importBulkContacts.mockResolvedValue({ success: true, added: 0, skipped: 1, total: 1 });
    open('/contacts?list=Shops');
    await click('Add');
    const sheet = await inSheet('Add people');
    fireEvent.click(sheet.getByRole('button', { name: 'One person' }));
    fireEvent.change(sheet.getByLabelText('Email address'), { target: { value: 'maya@cafe.example' } });
    expect(sheet.getByLabelText('Which list')).toHaveValue('Shops');
    fireEvent.click(sheet.getByRole('button', { name: 'Add 1 person' }));
    expect(await sheet.findByRole('alert')).toHaveTextContent('already on this list');
    expect(sheet.getByLabelText('Email address')).toHaveValue('maya@cafe.example');
  });
});

describe('one list', () => {
  it('checks the new addresses to the end and says what came out', async () => {
    on.verifyContactList.mockResolvedValueOnce({ summary: { total: 100, valid: 99, risky: 0, invalid: 1 }, last: 100 }).mockResolvedValueOnce({ summary: { total: 5, valid: 5, risky: 0, invalid: 0 }, last: null });
    open('/contacts?list=Shops');
    await click('Check addresses');
    expect(await screen.findByText('105 addresses checked')).toBeInTheDocument();
    expect(on.verifyContactList.mock.calls).toEqual([['Shops', { only: 'unchecked', after: 0 }], ['Shops', { only: 'unchecked', after: 100 }]]);
  });

  it('shows someone with their replies, and takes them off after asking', async () => {
    open('/contacts?list=Shops');
    await click('maya@cafe.example');
    const sheet = await inSheet('maya@cafe.example');
    expect(sheet.getByText('Harbor Café')).toBeInTheDocument();
    expect(await sheet.findByRole('link', { name: /Tell me more/ })).toHaveAttribute('href', '/inbox/9');
    fireEvent.click(sheet.getByRole('button', { name: 'Take off this list' }));
    const sure = await inSheet('Take maya@cafe.example off?');
    expect(on.removeContacts).not.toHaveBeenCalled();
    fireEvent.click(sure.getByRole('button', { name: 'Take off the list' }));
    await waitFor(() => expect(on.removeContacts).toHaveBeenCalledWith('Shops', { ids: [1] }));
  });

  it('takes every invalid address off at once', async () => {
    open('/contacts?list=Shops');
    await click(/^Invalid/);
    await waitFor(() => expect(on.getListPeople).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'invalid' })));
    await click('Take it off the list');
    fireEvent.click((await inSheet('Take 1 invalid address off?')).getByRole('button', { name: 'Take off the list' }));
    await waitFor(() => expect(on.removeContacts).toHaveBeenCalledWith('Shops', { status: 'invalid' }));
  });

  it('says when a list isn’t there', async () => {
    open('/contacts?list=Old');
    expect(await screen.findByText('There’s no list called “Old”')).toBeInTheDocument();
  });
});

it('warns before emailing someone who unsubscribed again', async () => {
  open('/contacts?show=blocked');
  fireEvent.keyDown(await screen.findByRole('button', { name: 'More actions' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Allow emails again' }));
  const sheet = await inSheet('Allow emails to gone@shop.example?');
  expect(sheet.getByText(/They asked not to get your emails/)).toBeInTheDocument();
  fireEvent.click(sheet.getByRole('button', { name: 'Allow emails again' }));
  await waitFor(() => expect(on.removeSuppression).toHaveBeenCalledWith('gone@shop.example'));
});
