import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChefHat, MapPin, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSessionUser } from "@/hooks/use-session";
import { inr, kitchenCost } from "@/lib/pricing";
import { getMyKitchens, getMyKitchenLeads, saveKitchenRate, submitKitchenBid } from "@/lib/mongo-data.functions";

export const Route = createFileRoute("/_authenticated/kitchen")({
  head: () => ({
    meta: [
      { title: "Kitchen Dashboard — CaterX" },
      { name: "description", content: "Manage your approved kitchen's plate rate and assigned catering leads." },
      { property: "og:title", content: "Kitchen Dashboard — CaterX" },
      { property: "og:description", content: "Manage your kitchen rate and assigned event leads." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: KitchenDashboard,
});

const STATUS_LABEL: Record<string, string> = {
  new: "New",
  broadcasted: "RFQ sent",
  assigned: "Assigned",
  deposit: "Deposit paid",
  completed: "Completed",
};

function KitchenDashboard() {
  const { user, ready } = useSessionUser();
  const queryClient = useQueryClient();
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [bidDrafts, setBidDrafts] = useState<Record<string, string>>({});
  const ownerEmail = user?.email?.toLowerCase();

  const kitchens = useQuery({
    queryKey: ["my-kitchens", ownerEmail],
    enabled: Boolean(ownerEmail),
    queryFn: async () => {
      const token = localStorage.getItem("caterx_session_token");
      return getMyKitchens({ data: { token } }) as Promise<any[]>;
    },
  });

  const leads = useQuery({
    queryKey: ["my-kitchen-leads", ownerEmail],
    enabled: Boolean(ownerEmail),
    queryFn: async () => {
      const token = localStorage.getItem("caterx_session_token");
      return getMyKitchenLeads({ data: { token } }) as Promise<any[]>;
    },
  });

  const saveRate = async (vendorId: string) => {
    const rate = Number(rateDrafts[vendorId]);
    if (!Number.isInteger(rate) || rate < 50 || rate > 5000) {
      toast.error("Enter a whole-rupee rate from ₹50 to ₹5,000 per plate");
      return;
    }
    const token = localStorage.getItem("caterx_session_token");
    const result = await saveKitchenRate({ data: { token, id: vendorId, rate } }).catch(() => null);
    if (!result?.success) { toast.error("Could not save your rate"); return; }
    setRateDrafts((drafts) => ({ ...drafts, [vendorId]: String(rate) }));
    toast.success("Plate rate updated");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-kitchens", ownerEmail] }),
      queryClient.invalidateQueries({ queryKey: ["my-kitchen-leads"] }),
    ]);
  };

  const respondToRfq = async (leadId: string, vendorId: string, response: "accepted" | "declined") => {
    const bidPerPlate = response === "accepted" ? Number(bidDrafts[leadId]) : undefined;
    if (response === "accepted" && (!Number.isInteger(bidPerPlate) || (bidPerPlate ?? 0) < 50 || (bidPerPlate ?? 0) > 5000)) {
      toast.error("Enter a whole-rupee bid from ₹50 to ₹5,000 per plate");
      return;
    }
    const token = localStorage.getItem("caterx_session_token");
    const result = await submitKitchenBid({ data: { token, leadId, vendorId, response, bidPerPlate } }).catch(() => null);
    if (!result?.success) { toast.error("Could not submit your response"); return; }
    toast.success(response === "accepted" ? "Bid submitted to CaterX" : "RFQ declined");
    await queryClient.invalidateQueries({ queryKey: ["my-kitchen-leads"] });
  };

  if (!ready || kitchens.isPending) {
    return <main className="mx-auto max-w-6xl px-4 py-16 text-center text-muted-foreground">Loading your kitchen dashboard…</main>;
  }

  if (kitchens.isError) {
    return <main className="mx-auto max-w-6xl px-4 py-16 text-center"><p className="text-destructive">Could not load your kitchens.</p><Button className="mt-4" onClick={() => void kitchens.refetch()}>Try again</Button></main>;
  }

  const ownKitchens = kitchens.data ?? [];
  const assignedLeads = leads.data ?? [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">CaterX partners</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl">Kitchen dashboard</h1>
          <p className="mt-2 text-muted-foreground">Set your plate rate and review events assigned to your kitchen.</p>
        </div>
        <ChefHat className="h-9 w-9 text-primary" aria-hidden="true" />
      </div>

      {ownKitchens.length === 0 ? (
        <section className="mt-8 border-y py-12 text-center">
          <h2 className="text-2xl font-semibold">No kitchen linked yet</h2>
          <p className="mx-auto mt-2 max-w-lg text-muted-foreground">Apply with this account to link a kitchen, or ask CaterX to connect an existing kitchen to your sign-in email.</p>
          <Button asChild className="mt-6"><Link to="/partners">Apply as a kitchen</Link></Button>
        </section>
      ) : (
        <>
          <section className="mt-8" aria-labelledby="your-kitchens-heading">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="your-kitchens-heading" className="text-2xl font-semibold">Your kitchens</h2>
              <span className="text-sm text-muted-foreground">{ownKitchens.length} linked</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {ownKitchens.map((kitchen) => {
                const isApproved = kitchen.status === "approved";
                const rateValue = rateDrafts[kitchen.id] ?? String(kitchen.price_per_plate);
                return (
                  <article key={kitchen.id} className="border bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-semibold">{kitchen.kitchen_name}</h3>
                        <p className="text-sm text-muted-foreground">{kitchen.city} · {kitchen.capacity.toLocaleString("en-IN")} plates/day</p>
                      </div>
                      <span className={isApproved ? "bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary" : "bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground"}>
                        {kitchen.status === "approved" ? "Approved" : kitchen.status === "rejected" ? "Not approved" : "Under review"}
                      </span>
                    </div>
                    <div className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
                      <div className="grid gap-1.5">
                        <Label htmlFor={`rate-${kitchen.id}`}>Plate rate (₹)</Label>
                        <Input
                          id={`rate-${kitchen.id}`}
                          type="number"
                          inputMode="numeric"
                          min={50}
                          max={5000}
                          step={1}
                          value={rateValue}
                          disabled={!isApproved}
                          onChange={(event) => setRateDrafts((drafts) => ({ ...drafts, [kitchen.id]: event.target.value }))}
                        />
                      </div>
                      <Button disabled={!isApproved} onClick={() => void saveRate(kitchen.id)}>Save rate</Button>
                    </div>
                    {!isApproved && <p className="mt-2 text-xs text-muted-foreground">Rate editing opens after kitchen approval.</p>}
                  </article>
                );
              })}
            </div>
          </section>

          <section className="mt-10 border-t pt-8" aria-labelledby="assigned-leads-heading">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="assigned-leads-heading" className="text-2xl font-semibold">RFQs and assigned events</h2>
                <p className="mt-1 text-sm text-muted-foreground">Accept or decline incoming RFQs, submit a plate bid, and review assigned events.</p>
              </div>
              <span className="text-sm text-muted-foreground">{assignedLeads.length} opportunities</span>
            </div>
            {leads.isPending && <p className="py-8 text-center text-muted-foreground">Loading assigned events…</p>}
            {leads.isError && <p className="py-8 text-center text-destructive">Could not load assigned events.</p>}
            {!leads.isPending && !leads.isError && assignedLeads.length === 0 && (
              <p className="border-y py-10 text-center text-muted-foreground">No RFQs or assigned events are available yet.</p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {assignedLeads.map((lead) => {
                const kitchen = ownKitchens.find((item) => lead.assigned_vendor_id === item.id || lead.invited_vendor_ids?.includes(item.id));
                if (!kitchen) return null;
                return (
                  <article key={lead.id} className="border bg-card p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{lead.event_type} · {lead.meal_format}</h3>
                        <p className="text-sm text-muted-foreground">{lead.contact_name} · {lead.phone}</p>
                      </div>
                      <span className="bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground">
                        {lead.assigned_vendor_id === kitchen.id ? (STATUS_LABEL[lead.status] ?? lead.status) : "Not Assigned"}
                      </span>
                    </div>
                    <div className="mt-4 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                      <span className="flex items-center gap-2"><Users className="h-4 w-4" />{lead.guests.toLocaleString("en-IN")} guests</span>
                      <span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{new Date(`${lead.event_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                      <span className="flex items-center gap-2 sm:col-span-2"><MapPin className="h-4 w-4 shrink-0" />{lead.location}</span>
                    </div>
                    <div className="mt-4 border-t pt-3 text-sm">
                      <p className="text-muted-foreground">{kitchen.kitchen_name} · {inr(kitchen.price_per_plate)}/plate listed</p>
                      {lead.assigned_vendor_id === kitchen.id && lead.selected_bid_per_plate ? (
                        <p className="mt-1 font-semibold text-primary">Confirmed booking at {inr(lead.selected_bid_per_plate)}/plate · {inr(kitchenCost(lead.selected_bid_per_plate, lead.guests))} total</p>
                      ) : lead.bid_approval?.vendor_id === kitchen.id && lead.bid_approval.status === "pending_customer" ? (
                        <p className="mt-1 font-semibold text-amber-600">Awaiting customer approval of your bid at {inr(lead.bid_approval.bid_per_plate)}/plate</p>
                      ) : lead.bid_approval?.vendor_id === kitchen.id && lead.bid_approval.status === "declined" ? (
                        <p className="mt-1 font-semibold text-destructive">Customer declined your bid at {inr(lead.bid_approval.bid_per_plate)}/plate</p>
                      ) : (
                        <p className="mt-1 font-semibold text-primary">Calculated kitchen cost: {inr(kitchenCost(kitchen.price_per_plate, lead.guests))}</p>
                      )}
                    </div>
                    {lead.status === "broadcasted" && (
                      <div className="mt-4 flex gap-3">
                        <div className="grid w-full gap-1.5">
                          <Label htmlFor={`bid-${lead.id}`}>Your bid (₹)</Label>
                          <Input
                            id={`bid-${lead.id}`}
                            type="number"
                            inputMode="numeric"
                            min={50}
                            max={5000}
                            step={1}
                            value={bidDrafts[lead.id]}
                            onChange={(event) => setBidDrafts((drafts) => ({ ...drafts, [lead.id]: event.target.value }))}
                          />
                        </div>
                        <Button disabled={!Number.isInteger(Number(bidDrafts[lead.id])) || Number(bidDrafts[lead.id]) < 50 || Number(bidDrafts[lead.id]) > 5000} onClick={() => void respondToRfq(lead.id, kitchen.id, "accepted")}>Submit bid</Button>
                        <Button variant="destructive" onClick={() => void respondToRfq(lead.id, kitchen.id, "declined")}>Decline RFQ</Button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </main>
  );
}