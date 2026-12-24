import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { draftFromSaved, newDraft, savedDraft, type QuickDraft } from '@/components/quicksend/draft';

const DEVICE = 'peakx-device-id';
const newDevice = () => {
  const id = `dev_${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  localStorage.setItem(DEVICE, id);
  return id;
};
const device = () => localStorage.getItem(DEVICE) || newDevice();

async function store(draft: QuickDraft) {
  try {
    await api.saveDeviceState(device(), savedDraft(draft));
  } catch (e) {
    // Someone else signed in here before, and this device's draft is theirs.
    if (!/device id is taken/i.test(e instanceof Error ? e.message : '')) throw e;
    await api.saveDeviceState(newDevice(), savedDraft(draft));
  }
}

export type ChangeQuick = (next: Partial<QuickDraft> | ((draft: QuickDraft) => Partial<QuickDraft>)) => void;

/** The Quick Send you're working on. It saves itself, and waits for you on this device. */
export function useQuickDraft() {
  const [draft, setDraft] = useState<QuickDraft | null>(null);
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const newest = useRef<QuickDraft | null>(null);
  const unsaved = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const line = useRef<Promise<void>>(Promise.resolve());

  const save = useCallback(() => {
    clearTimeout(timer.current);
    if (!unsaved.current || !newest.current) return line.current;
    unsaved.current = false;
    const sent = newest.current;
    // One after the other, so an older one never lands last.
    line.current = line.current.then(() => store(sent)).then(
      () => { if (!unsaved.current) setState('saved'); },
      () => { unsaved.current = true; setState('failed'); },
    );
    return line.current;
  }, []);

  useEffect(() => {
    let here = true;
    const ready = (d: QuickDraft) => { if (here) { newest.current = d; setDraft(d); } };
    api.getDeviceState(device()).then((s) => ready(draftFromSaved(s)), () => { ready(newDraft()); if (here) setState('failed'); });
    const leaving = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', leaving);
    return () => { here = false; document.removeEventListener('visibilitychange', leaving); save(); };
  }, [save]);

  const change = useCallback<ChangeQuick>((next) => {
    const before = newest.current;
    if (!before) return;
    const after = { ...before, ...(typeof next === 'function' ? next(before) : next) };
    newest.current = after;
    unsaved.current = true;
    setDraft(after);
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 1200);
  }, [save]);

  return { draft, change, save, state };
}
