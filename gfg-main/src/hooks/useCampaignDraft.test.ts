import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type CampaignChanges } from '@/api';
import { newDraft, newFollowUp, type CampaignDraft } from '@/components/campaigns/draft';
import { useCampaignDraft } from './useCampaignDraft';

vi.mock('@/api', () => ({ api: { saveCampaign: vi.fn() } }));
const saveCampaign = vi.mocked(api.saveCampaign);

/** The server's side: gives ids, and answers when we say so. */
let answers: { ok: () => Promise<void>; fail: (why: string) => Promise<void> }[] = [];
let ids = 100;
beforeEach(() => {
  vi.useFakeTimers();
  answers = [];
  ids = 100;
  saveCampaign.mockReset().mockImplementation((id, changes: CampaignChanges) => new Promise((ok, no) => {
    const settle = (now: () => void) => act(async () => { now(); await vi.advanceTimersByTimeAsync(0); });
    answers.push({
      ok: () => settle(() => ok({ success: true, id: id ?? 7, step_ids: changes.steps.map((s) => s.id ?? ++ids) })),
      fail: (why) => settle(() => no(new Error(why))),
    });
  }));
});
afterEach(() => vi.useRealTimers());

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const sent = (n: number) => saveCampaign.mock.calls[n][1];
const draft = (change: Partial<CampaignDraft> = {}): CampaignDraft => ({ ...newDraft('UTC'), name: 'Shops', ...change });

function open({ id = 7 as number | null, stored = draft(), autosave = true } = {}) {
  const onCreated = vi.fn();
  const onLeave = vi.fn();
  const hook = renderHook(() => useCampaignDraft({ id, start: stored, stored, autosave, onCreated, onLeave }));
  return { ...hook, now: () => hook.result.current, onCreated, onLeave };
}

describe('useCampaignDraft', () => {
  it('saves a draft shortly after you stop, once', async () => {
    const { now } = open();
    act(() => now().change({ name: 'Shops A' }));
    await wait(1000);
    act(() => now().change({ name: 'Shops AB' }));
    await wait(1000);
    expect(saveCampaign).not.toHaveBeenCalled();
    expect(now().dirty).toBe(true);
    await wait(600);
    await answers[0].ok();
    expect(sent(0).name).toBe('Shops AB');
    expect(now().dirty).toBe(false);
    await wait(60_000);
    expect(saveCampaign).toHaveBeenCalledTimes(1);
  });

  it('saves what was typed during a save right after it, never at the same time', async () => {
    const { now } = open();
    act(() => now().change({ name: 'One' }));
    act(() => { now().save(); });
    await wait(0);
    act(() => now().change({ name: 'Two' }));
    act(() => { now().save(); });
    await wait(0);
    expect(saveCampaign).toHaveBeenCalledTimes(1);
    await answers[0].ok();
    expect(now().draft.name).toBe('Two');
    expect(sent(1).name).toBe('Two');
    await answers[1].ok();
    expect(now().dirty).toBe(false);
  });

  it('doesn’t save a new campaign before it has a name, then tells its id', async () => {
    const { now, onCreated } = open({ id: null, stored: draft({ name: '' }) });
    act(() => now().change({ contact_list: 'Cafés' }));
    let saved: number | null | undefined;
    await act(async () => { saved = await now().save(); });
    expect(saved).toBeNull();
    expect(saveCampaign).not.toHaveBeenCalled();
    act(() => now().change({ name: 'Cafés, May' }));
    act(() => { now().save(); });
    await wait(0);
    await answers[0].ok();
    expect(saveCampaign.mock.calls[0][0]).toBeNull();
    expect(onCreated).toHaveBeenCalledWith(7);
    expect(now().id).toBe(7);
  });

  it('keeps the name it had while the box is empty, and still saves the rest', async () => {
    const { now } = open();
    act(() => now().change({ name: '  ', contact_list: 'Cafés' }));
    await wait(1500);
    expect(sent(0)).toMatchObject({ name: 'Shops', contact_list: 'Cafés' });
  });

  it('gives follow-ups their ids, also when one was removed meanwhile', async () => {
    const { now } = open();
    const [a, b] = [newFollowUp(0), newFollowUp(1)];
    act(() => now().change({ followUps: [a, b] }));
    act(() => { now().save(); });
    await wait(0);
    act(() => now().change((d) => ({ followUps: d.followUps.filter((f) => f.key !== a.key) })));
    await answers[0].ok();
    expect(now().draft.followUps).toEqual([expect.objectContaining({ key: b.key, id: 102 })]);
    await wait(1500);
    expect(sent(1).steps).toEqual([expect.objectContaining({ id: 102, step_number: 2 })]);
  });

  it('says why a save failed and tries again', async () => {
    const { now } = open();
    act(() => now().change({ name: 'Two' }));
    await wait(1500);
    await answers[0].fail('No connection');
    expect(now().failure).toBe('No connection');
    await wait(10_000);
    await answers[1].fail('No connection');
    await wait(10_000);
    await answers[2].ok();
    expect(now().failure).toBeNull();
    expect(now().dirty).toBe(false);
  });

  it('saves when you leave, and says if that made the campaign', async () => {
    const { now, unmount, onCreated, onLeave } = open({ id: null, stored: draft({ name: '' }) });
    act(() => now().change({ name: 'New' }));
    unmount();
    expect(onLeave).toHaveBeenCalledWith(expect.objectContaining({ isNew: true }));
    await wait(0);
    await answers[0].ok();
    await expect(onLeave.mock.calls[0][0].saving).resolves.toBe(7);
    expect(onCreated).not.toHaveBeenCalled(); // the page is gone: don't pull anyone back to it
  });

  it('leaves quietly when there is nothing to save', () => {
    const { unmount, onLeave } = open();
    unmount();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('saves when you switch to another app', async () => {
    const { now } = open();
    act(() => now().change({ name: 'Two' }));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await wait(0);
    expect(sent(0).name).toBe('Two');
    vi.restoreAllMocks();
  });

  it('never saves a paused campaign by itself, and hands over what is left unsaved', async () => {
    const { now, unmount, onLeave } = open({ autosave: false });
    act(() => now().change({ name: 'Two' }));
    await wait(60_000);
    expect(saveCampaign).not.toHaveBeenCalled();
    unmount();
    expect(onLeave).toHaveBeenCalledWith({ draft: expect.objectContaining({ name: 'Two' }), saving: null, isNew: false });
  });

  it('goes back to what was saved', () => {
    const { now } = open({ autosave: false });
    act(() => now().change({ name: 'Two' }));
    act(() => now().discard());
    expect(now().draft.name).toBe('Shops');
    expect(now().dirty).toBe(false);
  });
});
