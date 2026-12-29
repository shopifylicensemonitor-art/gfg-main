import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Holds a drawing's movement until you've scrolled to it, then lets it play once (index.css). */
export function Seen({ className, children }: { className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !box.current) return;
    const watcher = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setSeen(true); }, { threshold: 0.4 });
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [seen]);
  return <div ref={box} data-seen={seen} className={className}>{children}</div>;
}
