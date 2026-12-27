import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';

/** The top of an open list: on phones with the way back to all of them. */
export function PaneHeader({ title, detail, children }: { title: string; detail: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex items-start gap-1">
      <Link to="/contacts" aria-label="Back to all lists" className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground lg:hidden"><ChevronLeft aria-hidden="true" className="h-5 w-5" /></Link>
      <div className="min-w-0 flex-1 pt-1.5 lg:pt-0">
        <h2 className="text-lg font-semibold leading-7 tracking-tight text-foreground [overflow-wrap:anywhere]">{title}</h2>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </header>
  );
}
