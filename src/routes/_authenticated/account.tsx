import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, MapPin, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PortfolioImages } from "@/components/PortfolioImages";
import { estimateDisclosure, inr } from "@/lib/pricing";
import { decideBidApproval, getMyLeads, type SerializedLead } from "@/lib/mongo-data.functions";
import { validPortfolioUrl } from "@/lib/portfolio";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "My Catering Requests — CaterX" },
      { name: "description", content: "Track the status of your catering requests." },
      { property: "og:title", content: "My Catering Requests — CaterX" },
      { property: "og:description", content: "Track your catering requests." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Account,
});

const LABEL: Record<string, string> = { new: "Received", broadcasted: "Finding caterer", assigned: "Caterer assigned", deposit: "Deposit paid", completed: "Completed" };

function Account() {
  const qc = useQueryClient();
  const q = useQuery<SerializedLead[]>({
    queryKey: ["my-leads"],
    queryFn: async () => {
      const token = localStorage.getItem("caterx_session_token");
      const data = await getMyLeads({ data: { token } });
      return data as unknown as SerializedLead[];
    },
  });

  const decide = async (id: string, decision: "approved" | "declined") => {
    const token = localStorage.getItem("caterx_session_token");
    const result = await decideBidApproval({ data: { token, id, decision } }).catch(() => null);
    if (!result?.success) { toast.error("Could not record your decision. Please try again."); return; }
    toast.success(decision === "approved" ? "Booking confirmed at the new rate" : "Bid declined");
    qc.invalidateQueries({ queryKey: ["my-leads"] });
  };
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
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                {l.bid_approval?.status === "pending_customer" ? "Awaiting your approval" : (LABEL[l.status] ?? l.status)}
              </span>
              <p className="mt-2 text-sm">{l.price_min != null && l.price_max != null ? `${l.price_estimate_source === "lowest_rate" ? "From " : ""}${inr(l.price_min)}${l.price_min !== l.price_max ? `–${inr(l.price_max)}` : ""}/plate estimated` : "Caterer quote needed"}</p>
              {l.price_estimate_source && <p className="mt-1 text-xs text-muted-foreground">{estimateDisclosure(l.price_estimate_source)}</p>}
              {l.bid_approval && (
                <div className="mt-2 text-sm">
                  <p>{l.bid_approval.kitchen_name} quoted {inr(l.bid_approval.bid_per_plate)}/plate ({inr(l.bid_approval.bid_total)} total)</p>
                  {validPortfolioUrl(l.bid_approval.portfolio_url) && <a className="text-primary underline" href={validPortfolioUrl(l.bid_approval.portfolio_url) ?? undefined} target="_blank" rel="noopener noreferrer">View caterer portfolio</a>}
                  {l.bid_approval.portfolio_url && validPortfolioUrl(l.bid_approval.portfolio_url) && <PortfolioImages kind="customer" id={l.id} url={l.bid_approval.portfolio_url} />}
                  <div className="mt-2 flex justify-end gap-2">
                    <Button size="sm" variant="outline" disabled={l.bid_approval.status !== "pending_customer"} onClick={() => void decide(l.id, "declined")}>Decline</Button>
                    <Button size="sm" disabled={l.bid_approval.status !== "pending_customer"} onClick={() => void decide(l.id, "approved")}>Approve bid</Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
