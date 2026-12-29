import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type CampaignChanges } from '@/api';
import { changesOf, withIds, type CampaignDraft } from '@/components/campaigns/draft';
import { errorText } from '@/lib/format';

export type ChangeDraft = (change: Partial<CampaignDraft> | ((draft: CampaignDraft) => Partial<CampaignDraft>)) => void;

interface Options {
  /** null until its first save. */
  id: number | null;
  /** What is on the screen to begin with. */
  start: CampaignDraft;
  /** What the server has. */
  stored: CampaignDraft;
  /** Save by itself as you go. */
  autosave: boolean;
  /** Its first save gave it an id. Not called once the page is left. */
  onCreated: (id: number) => void;
  /** The page is left with changes that aren't saved. For a draft, `saving` settles when they are. */
  onLeave: (left: { draft: CampaignDraft; saving: Promise<number | null> | null; isNew: boolean }) => void;
}

/**
 * A campaign while it's being written: what's on the screen, and getting it
 * saved. Saves run one after another, always with the newest text. A draft
 * saves itself shortly after each change, when you switch to another tab or
 * app, and when you leave.
 */
export function useCampaignDraft({ id: startId, start, stored, autosave, onCreated, onLeave }: Options) {
  const [draft, setDraft] = useState(start);
  const [saving, setSaving] = useState(false);
  /** A new object each time, so every failure leads to another try. */
  const [failure, setFailure] = useState<{ message: string } | null>(null);

  const newest = useRef(start);
  const id = useRef(startId);
  const kept = useRef<CampaignChanges>(changesOf(stored));
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const here = useRef(true);
  const calls = useRef({ onCreated, onLeave });
  useEffect(() => { calls.current = { onCreated, onLeave }; });

  const change = useCallback<ChangeDraft>((next) => {
    newest.current = { ...newest.current, ...(typeof next === 'function' ? next(newest.current) : next) };
    setDraft(newest.current);
  }, []);

  /** What the server doesn't have yet. null: nothing, or it has no name so far. */
  const unsaved = useCallback((): CampaignChanges | null => {
    const changes = changesOf(newest.current);
    changes.name ||= id.current ? kept.current.name : ''; // it keeps its name while the box is empty
    return changes.name && JSON.stringify(changes) !== JSON.stringify(kept.current) ? changes : null;
  }, []);

  /** Resolves to the campaign's id, or null if it can't be saved without a name. */
  const save = useCallback((): Promise<number | null> => {
    const mine = line.current.then(async () => {
      const from = newest.current;
      const changes = unsaved();
      if (!changes) return id.current;
      setSaving(true);
      try {
        const isNew = !id.current;
        const saved = await api.saveCampaign(id.current, changes);
        id.current = saved.id;
        kept.current = { ...changes, steps: changes.steps.map((s, i) => ({ ...s, id: saved.step_ids[i] ?? null })) };
        newest.current = withIds(newest.current, from, saved.step_ids);
        setDraft(newest.current);
        setFailure(null);
        if (isNew && here.current) calls.current.onCreated(saved.id);
        return saved.id;
      } catch (e) {
        setFailure({ message: errorText(e) });
        throw e;
      } finally {
        setSaving(false);
      }
    });
    line.current = mine.catch(() => {});
    return mine;
  }, [unsaved]);

  useEffect(() => {
    if (!autosave || !id.current || !unsaved()) return;
    const timer = setTimeout(() => save().catch(() => {}), failure ? 10_000 : 1_500);
    return () => clearTimeout(timer);
  }, [draft, failure, autosave, save, unsaved]);

  useEffect(() => {
    const hidden = () => { if (autosave && document.hidden) save().catch(() => {}); };
    const closing = (e: BeforeUnloadEvent) => { if (!autosave && unsaved()) e.preventDefault(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('beforeunload', closing);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', closing);
    };
  }, [autosave, save, unsaved]);

  const autosaves = useRef(autosave);
  useEffect(() => () => {
    here.current = false;
    if (!unsaved()) return;
    calls.current.onLeave({ draft: newest.current, isNew: !id.current, saving: autosaves.current ? save() : null });
  }, [save, unsaved]);

  /** Go back to what the server has. */
  const discard = useCallback(() => { change(stored); }, [change, stored]);

  return { draft, change, save, discard, id: id.current, saving, dirty: unsaved() !== null, failure: failure?.message ?? null };
}
