import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { getSession, resendVerificationEmail, signIn, signUp } from "@/lib/auth.functions";
import { getMyKitchens } from "@/lib/mongo-data.functions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { SESSION_TOKEN_KEY, setSessionToken } from "@/hooks/use-session";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ returnTo: z.enum(["proposal", "menu", "reviews"]).optional() }),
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
  const { returnTo } = Route.useSearch();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);

  const go = useCallback(async (user: NonNullable<Awaited<ReturnType<typeof getSession>>>) => {
    if (returnTo) {
      if (returnTo === "reviews") {
        await nav({ to: "/reviews", replace: true });
        return;
      }
      await nav({ to: "/", hash: returnTo === "menu" ? "menu-planner" : "calculator", replace: true });
      return;
    }
    if (user.role === "admin") { await nav({ to: "/admin", replace: true }); return; }
    const token = localStorage.getItem("caterx_session_token");
    const kitchens = await getMyKitchens({ data: { token } });
    await nav({ to: kitchens.length ? "/kitchen" : "/account", replace: true });
  }, [nav, returnTo]);

  useEffect(() => {
    const token = localStorage.getItem("caterx_session_token");
    void getSession({ data: { token } }).then(async (user) => { if (user) await go(user); }).catch((error: unknown) => {
      console.error("Could not check existing session or open account", error);
      toast.error("Could not open your account. Please try again.");
    });
  }, [go]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    let result;
    try {
      result = mode === "in" ? await signIn({ data: { email, password: pw } }) : await signUp({ data: { email, password: pw } });
    } catch {
      setBusy(false);
      toast.error("Something went wrong. Please try again.");
      return;
    }
    setBusy(false);
    if (!result.success) {
      if ("verificationRequired" in result && result.verificationRequired) setPendingVerificationEmail(email.trim().toLowerCase());
      toast.error(result.error);
      return;
    }
    if ("verificationSent" in result) {
      setPendingVerificationEmail(result.email);
      toast.success("Verification email sent. Check your inbox.");
      return;
    }
    setSessionToken(result.token);
    toast.success(mode === "in" ? "Signed in" : "Account created");
    try {
      await go(result.user);
    } catch (error) {
      console.error("Could not open account after sign-in", error);
      toast.error("Signed in, but could not open your account. Please try again.");
    }
  };

  const resendEmailVerification = async () => {
    if (!email) return;
    setBusy(true);
    let result;
    try {
      result = await resendVerificationEmail({ data: { email } });
    } catch {
      setBusy(false);
      toast.error("Could not resend the email. Please try again.");
      return;
    }
    setBusy(false);
    if (!result.success) { toast.error(result.error); return; }
    setPendingVerificationEmail(email);
    toast.success("Verification email resent. Please check your inbox.");
  };

  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl bg-card p-8 shadow-elegant">
        <h1 className="text-3xl font-semibold">{mode === "in" ? "Sign in to CaterX" : "Create your CaterX account"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in to manage catering requests or your caterer account.</p>
        <form onSubmit={submit} className="mt-6 grid gap-4">
          <div className="grid gap-1.5"><Label>Email</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label>Password</Label><Input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "in" ? "Sign in" : "Sign up"}</Button>
        </form>
        <button className="mt-4 w-full text-sm text-primary hover:underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "No account? Sign up" : "Have an account? Sign in"}
        </button>
        {pendingVerificationEmail && (
          <div className="mt-5 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">
            <p className="font-medium">Verify {pendingVerificationEmail}</p>
            <p className="mt-1 text-muted-foreground">Check your inbox and activate the link before signing in.</p>
            <button type="button" className="mt-2 text-primary hover:underline" onClick={resendEmailVerification} disabled={busy}>Resend verification email</button>
          </div>
        )}
      </div>
    </main>
  );
}
