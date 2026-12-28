import { useCallback, useEffect, useRef, useState } from 'react';
import { hasText } from '@/lib/emailHtml';
import { fontAddress, fontsIn } from '@/lib/webFonts';
import { cn } from '@/lib/utils';

/** How most mail apps show an email: white, with their own font until the email brings one. */
const page = (html: string, fonts: string[]) => `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">${fonts.map((name) => `<link rel="stylesheet" href="${fontAddress(name).replace(/&/g, '&amp;')}">`).join('')}<style>
html{background:#fff}body{margin:0;padding:16px;font:15px/1.55 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1f2328;overflow-wrap:anywhere}
img{max-width:100%;height:auto}a{color:#1a56db}</style></head><body>${html}</body></html>`;

/**
 * An email as its reader sees it. It sits in a frame of its own where nothing
 * can run and links don't open, so neither an email's design nor something
 * hidden in an imported list can touch the app.
 */
export function EmailBody({ html, title, className, fonts = false }: { html: string; title: string; className?: string; /** Fetch its web fonts: for emails written here, not for ones you got. */ fonts?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const watcher = useRef<ResizeObserver>();

  const fit = useCallback(() => {
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    const measure = () => setHeight(Math.min(4000, Math.max(80, Math.ceil(body.getBoundingClientRect().height))));
    measure();
    // Pictures arrive later, and the frame gets narrower when the phone turns.
    watcher.current?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      watcher.current = new ResizeObserver(measure);
      watcher.current.observe(body);
    }
  }, []);
  useEffect(() => () => watcher.current?.disconnect(), []);

  return (
    <iframe
      ref={frame}
      title={title}
      // Same-origin only so its height can be measured; without allow-scripts nothing in it can run.
      sandbox="allow-same-origin"
      srcDoc={page(html, fonts ? fontsIn(html) : [])}
      onLoad={fit}
      style={{ height }}
      className={cn('block w-full border-0 bg-white', className)}
    />
  );
}

export interface EmailPreviewProps {
  subject: string;
  html: string;
  to: string;
  from?: string | null;
  /** Shown above the email, e.g. "Version A". */
  note?: string;
}

/** An email with its subject and who it's from and to, like the top of a mail app. */
export function EmailPreview({ subject, html, to, from, note }: EmailPreviewProps) {
  return (
    <article className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="space-y-1 border-b border-border px-4 py-3">
        {note && <p className="text-xs font-medium text-muted-foreground">{note}</p>}
        <h3 className="break-words text-sm font-semibold text-foreground">{subject || 'No subject'}</h3>
        <p className="break-words text-xs text-muted-foreground">
          {from && <>From {from}<br /></>}To {to}
        </p>
      </header>
      {hasText(html) ? <EmailBody fonts html={html} title={`Email to ${to}`} /> : <p className="p-4 text-sm text-muted-foreground">No message</p>}
    </article>
  );
}
