import { useEffect, useState } from 'react';

/** Height of the top bar on phones. */
const BAR = 56;

/** Whether the page has scrolled, and whether its large title is out of sight (or it has none), so the bar can name the page. */
export function useLargeTitle() {
  const [state, setState] = useState({ scrolled: false, titleGone: false });
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const title = document.querySelector('main h1')?.getBoundingClientRect();
      const next = { scrolled: window.scrollY > 4, titleGone: !title || title.height < 4 || title.bottom < BAR };
      setState((now) => (now.scrolled === next.scrolled && now.titleGone === next.titleGone ? now : next));
    };
    const soon = () => { frame ||= requestAnimationFrame(look); };
    look();
    // The title comes and goes as pages load and lists open.
    const page = document.querySelector('main');
    const watch = new MutationObserver(soon);
    if (page) watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.addEventListener('scroll', soon, { passive: true });
    return () => { cancelAnimationFrame(frame); watch.disconnect(); window.removeEventListener('scroll', soon); };
  }, []);
  return state;
}
