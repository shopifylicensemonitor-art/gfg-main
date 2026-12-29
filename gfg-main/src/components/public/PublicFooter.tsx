import { Link } from 'react-router-dom';
import { LogoMark } from '@/components/LogoMark';

const LINKS = [
  { label: 'Pricing', to: '/pricing' },
  { label: 'Privacy Policy', to: '/privacy' },
  { label: 'Terms of Service', to: '/terms' },
  { label: 'Contact', to: '/contact' },
  { label: 'Blog', to: '/blog' },
  { label: 'About', to: '/about' },
  { label: 'Report abuse', to: '/report-abuse' },
];

/** Bottom of the public pages. */
export function PublicFooter() {
  return (
    <footer className="border-t border-border text-sm text-muted-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="More pages" className="-mx-3 flex flex-wrap lg:order-last">
          {LINKS.map((l) => (
            <Link key={l.to} to={l.to} className="px-3 py-3 transition-colors hover:text-foreground">{l.label}</Link>
          ))}
        </nav>
        <p className="flex items-center gap-2.5">
          <LogoMark className="h-8 w-8" />
          © {new Date().getFullYear()} Peak Xender. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
