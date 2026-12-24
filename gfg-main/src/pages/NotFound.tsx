import { Link } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { PublicHeader } from "@/components/public/PublicHeader";

const NotFound = () => {
  const signedIn = Boolean(localStorage.getItem("auth_token"));

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SEO title="404 Page Not Found" description="The page you are looking for does not exist." noindex={true} />
      <PublicHeader signedIn={signedIn} />
      <main id="main-content" className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 pb-24 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">This page doesn’t exist</h1>
        <p className="mt-2 text-base text-muted-foreground">The link may be old, or the address has a typing mistake.</p>
        <Button asChild className="mt-6">
          <Link to={signedIn ? "/dashboard" : "/"}>{signedIn ? "Open your dashboard" : "Go to the home page"}</Link>
        </Button>
      </main>
    </div>
  );
};

export default NotFound;
