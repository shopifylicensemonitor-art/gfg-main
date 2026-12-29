import { useEffect, useRef, useState } from 'react';
import { isStill } from '@/lib/look';
import { startLandscape } from './drawLandscape';

/** The living range behind the home and sign-in pages. Where it can't run, a quiet night sky stays. */
export function Landscape() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    const calm = isStill() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const stop = startLandscape(canvas.current, { still: Boolean(calm) });
    setRuns(stop !== null);
    return () => stop?.();
  }, []);
  return (
    <div aria-hidden="true" className="landscape">
      <canvas ref={canvas} className={runs ? 'opacity-100' : 'opacity-0'} />
    </div>
  );
}
