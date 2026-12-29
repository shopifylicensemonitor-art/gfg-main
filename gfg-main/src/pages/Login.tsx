import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogoMark } from "@/components/LogoMark";
import { SEO } from "@/components/SEO";
import { Landscape } from "@/components/public/scene/Landscape";
import { getPreferences, startPage } from "@/lib/preferences";
import { navigateToRoute } from "../lib/router";

const getApiBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (import.meta.env.DEV) {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    return `http://${hostname}:3000`;
  }
  return '';
};

const API_BASE = getApiBaseUrl();

const AUTH_ERRORS: Record<string, string> = {
  signup_closed: "New sign-ups are closed right now. If you already have an account, sign in with the same Google address.",
  suspended: "This account is suspended. Contact support if you think this is a mistake.",
  unverified: "Google has not verified this email address, so it cannot sign in.",
  expired: "That sign-in took too long or started in another browser. Please try again.",
  not_configured: "Google sign-in is not set up on this server yet.",
  cancelled: "Google sign-in was cancelled.",
  failed: "Google sign-in failed. Please try again.",
};

const Login = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Already signed in: go straight to the app, without leaving this page in the Back history.
    if (localStorage.getItem("auth_token")) {
      navigate(startPage(getPreferences()), { replace: true });
      return;
    }

    const authError = new URLSearchParams(window.location.search).get("auth_error");
    if (authError) {
      setError(AUTH_ERRORS[authError] || AUTH_ERRORS.failed);
      // Clean URL without breaking the router state
      navigateToRoute("/login", { replace: true });
    }
  }, [navigate]);

  // Coming back from Google with the Back button restores this page from the
  // browser cache with the button still saying "Opening Google…"; reset it.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setLoading(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const handleGoogleLogin = () => {
    setLoading(true);
    setError(null);
    // The browser opens the server's start address itself, so the one-time
    // sign-in cookie is set by the server that checks it on the way back.
    window.location.href = `${API_BASE}/api/auth/google-start`;
  };

  return (
    <div className="dark world relative flex min-h-[100svh] flex-col items-center justify-center px-4 py-10 text-foreground">
      <Landscape />
      <SEO title="Sign in" description="Sign in to Peak Xender with your Google account, or create your account." noindex />
      <main id="main-content" className="relative z-10 w-full max-w-sm rounded-xl border border-border bg-card p-6 sm:p-8">
        <Link to="/" className="mx-auto flex w-fit items-center gap-2.5 text-base font-semibold">
          <LogoMark />
          Peak Xender
        </Link>
        <h1 className="mt-6 text-balance text-center text-xl font-semibold tracking-tight">Sign in or create your account</h1>

        {error && (
          <p role="alert" className="mt-5 rounded-control border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-foreground">
            {error}
          </p>
        )}

        {/* Google's own button colours, the same in both themes. */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-6 flex h-12 w-full items-center justify-center gap-3 rounded-control border border-[#747775] bg-white px-4 text-base font-medium text-[#1f1f1f] transition-colors hover:bg-[#f2f2f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
          {loading ? "Opening Google…" : "Sign in with Google"}
        </button>

        <p className="mt-5 text-center text-sm leading-relaxed text-muted-foreground">
          New here? This creates your own private account. Google shares only your name, picture and email address. You connect a mailbox later.
        </p>
      </main>
      <p className="mt-6 max-w-sm text-center text-sm text-muted-foreground">
        By signing in you agree to the <Link to="/terms" className="text-link hover:underline">Terms of Service</Link> and{" "}
        <Link to="/privacy" className="text-link hover:underline">Privacy Policy</Link>.
      </p>
    </div>
  );
};

export default Login;
