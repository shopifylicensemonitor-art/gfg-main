import { useEffect } from 'react';

/** Phones: the page's own buttons take the place of the bottom tabs. */
export function useFullPage(on: boolean) {
  useEffect(() => {
    if (!on) return;
    document.body.dataset.fullPage = 'true';
    return () => { delete document.body.dataset.fullPage; };
  }, [on]);
}
