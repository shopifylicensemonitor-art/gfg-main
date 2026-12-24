import { useState } from 'react';
import { showError, toast } from '@/hooks/use-toast';

/**
 * Runs what a button does, refreshes the page either way, then says what
 * happened. `busy` is the id of the one that is running.
 */
export function useAction(reload: () => Promise<void>) {
  const [busy, setBusy] = useState<string | number | null>(null);

  const run = async (id: string | number, action: () => Promise<string>) => {
    setBusy(id);
    let say: () => void;
    try {
      const done = await action();
      say = () => toast({ title: done });
    } catch (e) {
      say = () => showError(e);
    }
    await reload();
    setBusy(null);
    say();
  };
  return { busy, run };
}
