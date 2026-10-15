import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, MapPin, Plus, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/pricing";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "My Catering Requests — CaterConnect" },
      { name: "description", content: "Track the status of your catering requests." },
      { property: "og:title", content: "My Catering Requests — CaterConnect" },
      { property: "og:description", content: "Track your catering requests." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Account,
});

const LABEL: Record<string, string> = { new: "Received", broadcasted: "Finding kitchen", assigned: "Kitchen assigned", deposit: "Deposit paid", completed: "Completed" };

function Account() {
  const q = useQuery({
    queryKey: ["my-leads"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const { data, error } = await supabase.from("leads").select("*").eq("user_id", u.user!.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">My Requests</h1>
          <p className="text-muted-foreground">Quotes you requested while signed in.</p>
        </div>
        <Button asChild><Link to="/"><Plus className="h-4 w-4" /> New quote</Link></Button>
      </div>
      <div className="mt-6 grid gap-4">
        {q.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {q.data?.length === 0 && (
          <div className="rounded-2xl border bg-card p-10 text-center text-muted-foreground">
            No requests yet. Use the calculator on the home page to get a proposal.
          </div>
        )}
        {q.data?.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5">
            <div>
              <p className="font-semibold">{l.event_type} · {l.diet} {l.meal_format}</p>
              <div className="mt-1 flex flex-wrap gap-4 text-sm text-muted-foreground">
                <span className="flex items-center gap-1"><Users className="h-4 w-4" />{l.guests}</span>
                <span className="flex items-center gap-1"><CalendarDays className="h-4 w-4" />{l.event_date}</span>
                <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{l.location}</span>
              </div>
            </div>
            <div className="text-right">
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{LABEL[l.status] ?? l.status}</span>
              <p className="mt-2 text-sm">{inr(l.price_min)}–{inr(l.price_max)}/plate</p>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
