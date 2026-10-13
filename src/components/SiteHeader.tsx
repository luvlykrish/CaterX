import { Link, useRouter } from "@tanstack/react-router";
import { ChefHat, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export function SiteHeader() {
  const [email, setEmail] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setEmail(session?.user?.email ?? null);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") router.invalidate();
    });
    return () => data.subscription.unsubscribe();
  }, [router]);

  const linkCls = "text-sm font-medium text-muted-foreground hover:text-foreground transition-colors";
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Link to="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground">
            <ChefHat className="h-5 w-5" />
          </span>
          <span className="font-display text-xl font-semibold">CaterConnect</span>
        </Link>
        <nav className="flex items-center gap-4 sm:gap-6">
          <Link to="/partners" className={linkCls} activeProps={{ className: "text-foreground" }}>
            For Kitchens
          </Link>
          <Link to="/admin" className={linkCls} activeProps={{ className: "text-foreground" }}>
            Admin
          </Link>
          {email ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await supabase.auth.signOut();
                router.navigate({ to: "/auth", replace: true });
              }}
            >
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Sign out</span>
            </Button>
          ) : (
            <Link to="/auth" className={linkCls}>Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
