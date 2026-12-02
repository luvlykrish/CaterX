import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — CaterX" },
      { name: "description", content: "Sign in to the CaterX owner dashboard." },
      { property: "og:title", content: "Sign in — CaterX" },
      { property: "og:description", content: "Owner dashboard access." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const nav = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const go = async (uid: string, email: string | null) => {
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", uid).eq("role", "admin");
      if (data?.length) {
        nav({ to: "/admin", replace: true });
        return;
      }
      if (email) {
        const { data: kitchens } = await supabase.from("vendors").select("id").eq("owner_email", email.toLowerCase()).limit(1);
        if (kitchens?.length) {
          nav({ to: "/kitchen", replace: true });
          return;
        }
      }
      nav({ to: "/account", replace: true });
    };
    supabase.auth.getUser().then(({ data }) => { if (data.user) void go(data.user.id, data.user.email ?? null); });
    const { data } = supabase.auth.onAuthStateChange((e, s) => { if (e === "SIGNED_IN" && s) setTimeout(() => { void go(s.user.id, s.user.email ?? null); }, 0); });
    return () => data.subscription.unsubscribe();
  }, [nav]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = mode === "in"
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: `${window.location.origin}/auth` } });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    if (mode === "up" && !res.data.session) toast.success("Check your email to confirm your account.");
  };

  const google = async () => {
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin + "/auth" });
    if (r.error) toast.error("Google sign-in failed");
  };

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl bg-card p-8 shadow-elegant">
        <h1 className="text-3xl font-semibold">{mode === "in" ? "Sign in to CaterX" : "Create your CaterX account"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in to manage catering requests or your kitchen account.</p>
        <Button variant="outline" className="mt-6 w-full" onClick={google}>Continue with Google</Button>
        <div className="my-5 text-center text-xs text-muted-foreground">or</div>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5"><Label>Email</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label>Password</Label><Input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "in" ? "Sign in" : "Sign up"}</Button>
        </form>
        <button className="mt-4 w-full text-sm text-primary hover:underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "No account? Sign up" : "Have an account? Sign in"}
        </button>
      </div>
    </main>
  );
}
