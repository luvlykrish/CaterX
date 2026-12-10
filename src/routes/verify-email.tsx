import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { verifyEmail } from "@/lib/auth.functions";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/verify-email")({
  component: VerifyEmail,
});

function VerifyEmail() {
  const [state, setState] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email…");

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setState("error");
      setMessage("The verification link is invalid.");
      return;
    }

    void verifyEmail({ data: { token } }).then((result) => {
      if (result.success) {
        setState("success");
        setMessage(`Your email ${result.email} is now verified. You can sign in.`);
      } else {
        setState("error");
        setMessage(result.error);
      }
    }).catch(() => {
      setState("error");
      setMessage("We could not verify this email. Request a new verification link.");
    });
  }, []);

  return (
    <main className="mx-auto max-w-md px-4 py-20 text-center">
      <div className="rounded-2xl border bg-card p-8 shadow-elegant">
        {state === "loading" && <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />}
        {state === "success" && <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />}
        {state === "error" && <XCircle className="mx-auto h-12 w-12 text-destructive" />}
        <h1 className="mt-4 text-2xl font-semibold">Email verification</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        {state !== "loading" && (
          <Button asChild className="mt-6"><Link to="/auth">Go to sign in</Link></Button>
        )}
      </div>
    </main>
  );
}
