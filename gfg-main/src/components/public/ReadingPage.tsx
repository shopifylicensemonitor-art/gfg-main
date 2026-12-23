import { ReactNode, useEffect } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { PublicHeader } from './PublicHeader';
import { PublicFooter } from './PublicFooter';

interface ReadingPageProps {
  title: string;
  intro: ReactNode;
  /** For pages whose date matters, such as the Privacy Policy. */
  updated?: string;
  sections: { id: string; title: string; body: ReactNode }[];
}

/**
 * A page to read: Privacy, Terms, About. The home page's header and footer, a
 * comfortable line length, and a contents list that is folded on phones and
 * stays beside the text on desktop.
 */
export function ReadingPage({ title, intro, updated, sections }: ReadingPageProps) {
  const signedIn = Boolean(localStorage.getItem('auth_token'));
  const { hash, key } = useLocation();
  const wentBack = useNavigationType() === 'POP'; // also true for a page's first load

  // Pages change without a reload: start at the section a link names, or at the top.
  // Going back returns to where you were, which the browser does by itself.
  useEffect(() => {
    const section = hash ? document.getElementById(hash.slice(1)) : null;
    if (!section) {
      if (!wentBack) window.scrollTo(0, 0);
      return;
    }
    section.scrollIntoView();
    // The text gets longer when the font arrives: go to the section again, unless you've moved on.
    const moving = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
    const stop = new AbortController();
    moving.forEach((event) => window.addEventListener(event, () => stop.abort(), { signal: stop.signal, passive: true }));
    document.fonts?.ready.then(() => {
      if (!stop.signal.aborted) section.scrollIntoView();
      stop.abort();
    });
    return () => stop.abort();
  }, [hash, key, wentBack]);

  const contents = (linkClass: string) => (
    <ul>
      {sections.map((s) => (
        <li key={s.id}>
          <Link to={{ hash: s.id }} className={`block text-sm text-muted-foreground transition-colors hover:text-foreground ${linkClass}`}>{s.title}</Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div data-clarity-unmask="true" className="min-h-screen bg-background text-foreground">
      <PublicHeader signedIn={signedIn} buttonOnPhones />

      <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16 lg:pb-24 lg:pt-16">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24 border-l border-border">{contents('py-1.5 pl-4')}</div>
        </nav>

        <article className="max-w-[44rem]">
          {/* "!" because index.css shrinks every heading on phones. */}
          <h1 className="text-balance !text-3xl font-semibold tracking-tight sm:!text-4xl">{title}</h1>
          <p className="mt-4 text-pretty text-lg leading-relaxed text-muted-foreground">{intro}</p>
          {updated && <p className="mt-3 text-sm text-muted-foreground">Last updated {updated}</p>}

          <details className="group mt-6 rounded-xl border border-border lg:hidden">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between rounded-xl px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              On this page
              <ChevronDown aria-hidden="true" className="h-5 w-5 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <nav aria-label="On this page" className="border-t border-border px-4 py-1">{contents('py-3')}</nav>
          </details>

          {sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-6 pt-10 lg:scroll-mt-20 lg:pt-12">
              <h2 className="text-balance !text-xl font-semibold tracking-tight sm:!text-2xl">{s.title}</h2>
              <div className="mt-4 space-y-4 text-base leading-relaxed [&_a:hover]:underline [&_a]:font-medium [&_a]:text-link [&_code]:break-words [&_code]:text-sm [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                {s.body}
              </div>
            </section>
          ))}
        </article>
      </main>

      <PublicFooter />
    </div>
  );
}

/** Named facts: the name beside its text on wide screens, above it on phones. */
export function Facts({ items }: { items: { name: string; text: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-border border-y border-border">
      {items.map((item) => (
        <div key={item.name} className="gap-x-6 py-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
          <dt className="font-medium">{item.name}</dt>
          <dd className="text-muted-foreground max-sm:mt-1">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}
