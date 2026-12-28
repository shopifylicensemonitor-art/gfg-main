import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect, useState, useCallback, type ReactNode } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Landing from "./pages/Landing";
import { initCapacitor, isNativePlatform } from "./lib/capacitor";
import { navigateToRoute } from "./lib/router";
import { startKeepingPlace } from "./lib/keepPlace";
import clarity from "@microsoft/clarity";

// Lazy-load non-critical routes for faster initial load
const QuickSend = lazy(() => import("./pages/QuickSend"));
const Help = lazy(() => import("./pages/Help"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Tracker = lazy(() => import("./pages/Tracker"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Login = lazy(() => import("./pages/Login"));

// Peak Xender Integrated Pages
const Accounts = lazy(() => import("./pages/Accounts"));
const Campaigns = lazy(() => import("./pages/Campaigns"));
const CampaignDetail = lazy(() => import("./pages/CampaignDetail"));
const CampaignEdit = lazy(() => import("./pages/CampaignEdit"));
const Templates = lazy(() => import("./pages/Templates"));
const Contacts = lazy(() => import("./pages/Contacts"));
const Logs = lazy(() => import("./pages/Logs"));
const Settings = lazy(() => import("./pages/Settings"));
const Inbox = lazy(() => import("./pages/Inbox"));
const Account = lazy(() => import("./pages/Account"));
const Admin = lazy(() => import("./pages/Admin"));
const UiPreview = lazy(() => import("./pages/UiPreview"));

const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));

// Use HashRouter in native apps (no server to handle URL paths),
// BrowserRouter on web where Netlify handles routing.
const Router = isNativePlatform() ? HashRouter : BrowserRouter;

const loading = <div className="flex items-center justify-center h-screen text-muted-foreground bg-background">Loading...</div>;

/** A page that can't open never leaves the screen blank. */
const SafePages = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary resetKey={useLocation().pathname} loading={loading}><Suspense fallback={loading}>{children}</Suspense></ErrorBoundary>
);

const CLARITY_PROJECT_ID = "q6srfz9g0o";

// ---------------------------------------------------------------------------
// Security Protected Route Wrapper (JWT or PIN)
// ---------------------------------------------------------------------------
interface ProtectedRouteProps {
  children: React.ReactNode;
}

const ProtectedRoute = ({ children }: ProtectedRouteProps) => {
  const token = localStorage.getItem("auth_token");

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

// ---------------------------------------------------------------------------
// App Entry Component
// ---------------------------------------------------------------------------
/**
 * Store the JWT from the Google login redirect (?token=...) before the first
 * render, so protected routes see it, and strip it from the address bar
 * before analytics or anything else can read the URL.
 */
function captureLoginToken() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("token");
  if (!token) return;
  localStorage.setItem("auth_token", token);
  // Lets the app open your chosen start page once your layout has loaded.
  sessionStorage.setItem("peak:just-signed-in", "1");
  params.delete("token");
  const query = params.toString();
  const path = window.location.pathname === "/" || window.location.pathname === "/login"
    ? "/dashboard"
    : window.location.pathname;
  window.history.replaceState({}, "", `${path}${query ? `?${query}` : ""}${window.location.hash}`);
}
captureLoginToken();
startKeepingPlace();

const App = () => {
  const requirePin = useCallback((label: string, action: () => void) => {
    action();
  }, []);

  useEffect(() => {
    initCapacitor();
    
    // Microsoft Clarity shows how people use the pages. index.html hides the text on
    // signed-in pages from it, as the Privacy Policy says.
    if (import.meta.env.PROD) {
      clarity.init(CLARITY_PROJECT_ID);
    }
  }, []);

  return (
    <TooltipProvider>
      <Toaster />

      <Router>
        <SafePages>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/help" element={<Help />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            
            {/* Protected Peak Xender routes */}
            <Route 
              path="/send" 
              element={
                <ProtectedRoute>
                  <QuickSend />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/dashboard" 
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/tracker" 
              element={
                <ProtectedRoute>
                  <Tracker />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/accounts" 
              element={
                <ProtectedRoute>
                  <Accounts requirePin={requirePin} />
                </ProtectedRoute>
              } 
            />
            <Route path="/campaigns" element={<ProtectedRoute><Campaigns /></ProtectedRoute>} />
            <Route path="/campaigns/new" element={<ProtectedRoute><CampaignEdit /></ProtectedRoute>} />
            <Route path="/campaigns/:id/edit" element={<ProtectedRoute><CampaignEdit /></ProtectedRoute>} />
            <Route path="/campaigns/:id" element={<ProtectedRoute><CampaignDetail /></ProtectedRoute>} />
            <Route 
              path="/templates" 
              element={
                <ProtectedRoute>
                  <Templates requirePin={requirePin} />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/contacts" 
              element={
                <ProtectedRoute>
                  <Contacts />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/logs" 
              element={
                <ProtectedRoute>
                  <Logs />
                </ProtectedRoute>
              } 
            />
            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/settings/:section" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/ai-settings" element={<Navigate to="/settings/ai" replace />} />
            <Route 
              path="/inbox/:id?" 
              element={
                <ProtectedRoute>
                  <Inbox />
                </ProtectedRoute>
              } 
            />

            <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><Admin /></ProtectedRoute>} />
            <Route path="/profile" element={<Navigate to="/account" replace />} />
            {/* Other names for pages that already exist */}
            <Route path="/home" element={<Navigate to="/dashboard" replace />} />
            <Route path="/quick-send" element={<Navigate to="/send" replace />} />
            <Route path="/direct-send" element={<Navigate to="/send" replace />} />
            <Route path="/contacts/import" element={<Navigate to="/contacts?import=1" replace />} />
            {/* Hidden: the design system's building blocks */}
            <Route path="/ui" element={<ProtectedRoute><UiPreview /></ProtectedRoute>} />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </SafePages>
      </Router>
    </TooltipProvider>
  );
};

export default App;
