import { Link } from 'react-router-dom';
import { LogoMark } from '@/components/LogoMark';
import { Button } from '@/components/ui/button';

const LINKS = [
  { label: 'Features', to: '/#features' },
  { label: 'How it works', to: '/#how-it-works' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Your Google account', to: '/#security' },
  { label: 'Questions', to: '/#faq' },
  { label: 'Blog', to: '/blog' },
];

/** Top of the public pages. The home page has its own button on phones, within thumb reach, so there this is only the logo. */
export function PublicHeader({ signedIn, buttonOnPhones = false }: { signedIn: boolean; buttonOnPhones?: boolean }) {
  return (
    <header className="z-40 lg:sticky lg:bg-background lg:top-0 lg:border-b lg:border-border">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 text-base font-semibold text-foreground">
          <LogoMark />
          Peak Xender
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-7 text-sm text-muted-foreground lg:flex">
          {LINKS.map((l) => (
            <Link key={l.to} to={l.to} className="py-2 transition-colors hover:text-foreground">{l.label}</Link>
          ))}
        </nav>
        <Button asChild variant="outline" className={buttonOnPhones ? undefined : 'hidden sm:inline-flex'}>
          <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Open your dashboard' : 'Sign in'}</Link>
        </Button>
      </div>
    </header>
  );
}
