import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogoMark } from '@/components/LogoMark';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const LINKS = [
  { label: 'How it works', to: '/#how-it-works' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Your Google account', to: '/#security' },
  { label: 'Questions', to: '/#faq' },
  { label: 'Blog', to: '/blog' },
];

/** Top of the public pages. `overScene`: on the home page it floats over the landscape, and gets a floor once text passes under it. */
export function PublicHeader({ signedIn, buttonOnPhones = false, overScene = false }: { signedIn: boolean; buttonOnPhones?: boolean; overScene?: boolean }) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!overScene) return;
    const look = () => setMoved(window.scrollY > window.innerHeight * 0.6);
    look();
    window.addEventListener('scroll', look, { passive: true });
    return () => window.removeEventListener('scroll', look);
  }, [overScene]);
  return (
    <header className={cn('z-40', overScene
      ? cn('fixed inset-x-0 top-0 before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-24 before:bg-gradient-to-b before:from-[#04121c] before:from-45% before:to-transparent before:transition-opacity before:duration-300', moved ? 'before:opacity-100' : 'before:opacity-0')
      : 'lg:sticky lg:top-0 lg:border-b lg:border-border lg:bg-background')}>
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
        <Button asChild variant="outline" className={buttonOnPhones || overScene ? undefined : 'hidden sm:inline-flex'}>
          <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Open your dashboard' : 'Sign in'}</Link>
        </Button>
      </div>
    </header>
  );
}
