import { ReactNode, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { PublicHeader } from './PublicHeader';
import { PublicFooter } from './PublicFooter';

const isSignedIn = () => Boolean(localStorage.getItem('auth_token'));

/**
 * The frame for pages anyone may open: Help, Contact, Blog. Signed in, they sit
 * inside the app. Visitors get the public header and footer: the app's own frame
 * loads account data, which sent them to the login page.
 */
export function PageFrame({ children }: { children: ReactNode }) {
  const signedIn = isSignedIn();

  // Pages change without a reload: visitors come here from the footer, so start at the top.
  useEffect(() => {
    if (!signedIn) window.scrollTo(0, 0);
  }, [signedIn]);

  if (signedIn) return <AppShell>{children}</AppShell>;
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <PublicHeader signedIn={false} buttonOnPhones />
      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6">{children}</main>
      <PublicFooter />
    </div>
  );
}

/** "Back to Dashboard", only for people who have one. */
export function BackToDashboard() {
  if (!isSignedIn()) return null;
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit text-muted-foreground hover:text-foreground">
      <Link to="/dashboard">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to Dashboard
      </Link>
    </Button>
  );
}
