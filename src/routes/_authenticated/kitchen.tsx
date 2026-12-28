import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChefHat, MapPin, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstimateRateCards } from "@/components/EstimateRateCards";
import { PortfolioImages } from "@/components/PortfolioImages";
import { useSessionUser } from "@/hooks/use-session";
import { inr, kitchenCost, listedRateFor, SETUP_LABEL } from "@/lib/pricing";
import { getMyKitchens, getMyKitchenLeads, saveKitchenPortfolio, saveKitchenRate, submitKitchenBid } from "@/lib/mongo-data.functions";
import { portfolioUrlSchema, validPortfolioUrl } from "@/lib/portfolio";

export const Route = createFileRoute("/_authenticated/kitchen")({
  head: () => ({
    meta: [
      { title: "Caterer Dashboard — CaterX" },
      { name: "description", content: "Manage your approved caterer's plate rate and assigned catering leads." },
      { property: "og:title", content: "Caterer Dashboard — CaterX" },
      { property: "og:description", content: "Manage your caterer rate and assigned event leads." },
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
  const [portfolioDrafts, setPortfolioDrafts] = useState<Record<string, string>>({});
  const [savingPortfolio, setSavingPortfolio] = useState<string | null>(null);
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

  const saveRate = async (vendorId: string, slot: "primary" | "extra") => {
    const key = `${vendorId}:${slot}`;
    const rate = Number(rateDrafts[key]);
    if (!Number.isInteger(rate) || rate < 50 || rate > 5000) {
      toast.error("Enter a whole-rupee rate from ₹50 to ₹5,000 per plate");
      return;
    }
    const token = localStorage.getItem("caterx_session_token");
    const result = await saveKitchenRate({ data: { token, id: vendorId, slot, rate } }).catch(() => null);
    if (!result?.success) { toast.error("Could not save your rate"); return; }
    setRateDrafts((drafts) => ({ ...drafts, [key]: String(rate) }));
    toast.success("Plate rate updated");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-kitchens", ownerEmail] }),
      queryClient.invalidateQueries({ queryKey: ["my-kitchen-leads"] }),
    ]);
  };

  const savePortfolio = async (vendorId: string, value: string) => {
    const parsed = portfolioUrlSchema.safeParse(value);
    if (!parsed.success) { toast.error("Enter a valid HTTPS Google Drive sharing link"); return; }
    setSavingPortfolio(vendorId);
    try {
      const result = await saveKitchenPortfolio({ data: { token: localStorage.getItem("caterx_session_token"), id: vendorId, url: parsed.data } });
      if (!result.success) { toast.error(result.error); return; }
      setPortfolioDrafts((drafts) => ({ ...drafts, [vendorId]: parsed.data }));
      await queryClient.invalidateQueries({ queryKey: ["my-kitchens", ownerEmail] });
      toast.success("Portfolio link saved");
    } catch (error) {
      console.error("Could not save portfolio link", error);
      toast.error("Could not verify your portfolio link right now. Please try again later.");
    } finally {
      setSavingPortfolio(null);
    }
  };

  const respondToRfq = async (leadId: string, vendorId: string, response: "accepted" | "declined") => {
    const bidPerPlate = response === "accepted" ? Number(bidDrafts[`${leadId}:${vendorId}`]) : undefined;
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
    return <main className="mx-auto max-w-6xl px-4 py-16 text-center text-muted-foreground">Loading your caterer dashboard…</main>;
  }

  if (kitchens.isError) {
    return <main className="mx-auto max-w-6xl px-4 py-16 text-center"><p className="text-destructive">Could not load your caterers.</p><Button className="mt-4" onClick={() => void kitchens.refetch()}>Try again</Button></main>;
  }

  const ownKitchens = kitchens.data ?? [];
  const assignedLeads = leads.data ?? [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">CaterX partners</p>
          <h1 className="mt-2 text-3xl font-semibold sm:text-4xl"          >Caterer dashboard</h1>
                    <p className="mt-2 text-muted-foreground">Set your plate rate and review events assigned to your caterer business.</p>
        </div>
        <ChefHat className="h-9 w-9 text-primary" aria-hidden="true" />
      </div>

      {ownKitchens.length === 0 ? (
        <section className="mt-8 border-y py-12 text-center">
          <h2 className="text-2xl font-semibold">No caterer linked yet</h2>
          <p className="mx-auto mt-2 max-w-lg text-muted-foreground">Apply with this account to link a caterer, or ask CaterX to connect an existing caterer to your sign-in email.</p>
          <Button asChild className="mt-6"><Link to="/partners">Apply as a caterer</Link></Button>
        </section>
      ) : (
        <>
          <section className="mt-8" aria-labelledby="your-kitchens-heading">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="your-kitchens-heading" className="text-2xl font-semibold">Your caterers</h2>
              <span className="text-sm text-muted-foreground">{ownKitchens.length} linked</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {ownKitchens.map((kitchen) => {
                const isApproved = kitchen.status === "approved";
                const rows: { slot: "primary" | "extra"; setup: boolean; price: number }[] = [
                  { slot: "primary", setup: kitchen.includes_all_setup === true, price: kitchen.price_per_plate },
                  ...(kitchen.extra_rate ? [{ slot: "extra" as const, setup: kitchen.extra_rate.includes_all_setup === true, price: kitchen.extra_rate.price_per_plate }] : []),
                ];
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
                    {isApproved && (
                      <div className="mt-5 grid gap-2 border-t pt-4">
                        <Label htmlFor={`portfolio-${kitchen.id}`}>Google Drive portfolio link</Label>
                        <Input id={`portfolio-${kitchen.id}`} type="url" maxLength={2048} placeholder="https://drive.google.com/..." value={portfolioDrafts[kitchen.id] ?? kitchen.portfolio_url ?? ""} onChange={(event) => setPortfolioDrafts((drafts) => ({ ...drafts, [kitchen.id]: event.target.value }))} />
                        <p className="text-xs text-muted-foreground">Required for new RFQs. Add your rates, food photos or previous work, and set sharing to anyone with the link. Customers can see this link.</p>
                        <p className="text-xs font-medium text-destructive">Images must not contain any text; images with text will be rejected.</p>
                        <p className="text-xs text-muted-foreground">We check the linked file or folder is accessible when saved. Sharing settings can change; please keep it public.</p>
                        {!validPortfolioUrl(kitchen.portfolio_url) && <p className="text-xs text-destructive">Save a portfolio link to receive new RFQs.</p>}
                        {validPortfolioUrl(kitchen.portfolio_url) && !kitchen.portfolio_verified_at && <p className="text-xs text-destructive">This link has not been checked. Save it again to verify public access.</p>}
                        {validPortfolioUrl(kitchen.portfolio_url) && kitchen.portfolio_verified_at && <p className="text-xs text-muted-foreground">Access checked on {new Date(kitchen.portfolio_verified_at).toLocaleDateString("en-IN")}.</p>}
                        <Button variant="outline" disabled={savingPortfolio !== null} onClick={() => void savePortfolio(kitchen.id, portfolioDrafts[kitchen.id] ?? kitchen.portfolio_url ?? "")}>{savingPortfolio === kitchen.id ? "Saving..." : "Save portfolio link"}</Button>
                        {validPortfolioUrl(kitchen.portfolio_url) && <PortfolioImages kind="owner" id={kitchen.id} url={kitchen.portfolio_url} />}
                      </div>
                    )}
                    {rows.map((row) => {
                      const key = `${kitchen.id}:${row.slot}`;
                      const rateValue = rateDrafts[key] ?? String(row.price);
                      return (
                        <div key={row.slot} className="mt-5 grid gap-3 border-t pt-4 sm:grid-cols-2 sm:items-end">
                          <div className="grid gap-1.5">
                            <Label htmlFor={`rate-${key}`}>Plate rate (₹) — {row.setup ? SETUP_LABEL.all_setup : SETUP_LABEL.food}</Label>
                            <Input
                              id={`rate-${key}`}
                              type="number"
                              inputMode="numeric"
                              min={50}
                              max={5000}
                              step={1}
                              value={rateValue}
                              disabled={!isApproved}
                              onChange={(event) => setRateDrafts((drafts) => ({ ...drafts, [key]: event.target.value }))}
                            />
                          </div>
                          <Button className="sm:col-span-2" disabled={!isApproved} onClick={() => void saveRate(kitchen.id, row.slot)}>Save rate</Button>
                        </div>
                      );
                    })}
                    {!isApproved && <p className="mt-2 text-xs text-muted-foreground">Rate editing opens after caterer approval.</p>}
                    <EstimateRateCards vendorId={kitchen.id} cards={kitchen.estimate_rate_cards ?? []} approved={isApproved} onSaved={() => queryClient.invalidateQueries({ queryKey: ["my-kitchens", ownerEmail] })} />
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
                const kitchen = ownKitchens.find((item) => lead.kitchen_vendor_id === item.id);
                if (!kitchen) return null;
                const bidKey = `${lead.id}:${kitchen.id}`;
                return (
                  <article key={`${lead.id}-${kitchen.id}`} className="border bg-card p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{lead.event_type} · {lead.meal_format}</h3>
                        <p className="text-sm text-muted-foreground">{lead.phone ? `${lead.contact_name} · ${lead.phone}` : "Contact details available after customer approval and commission payment"}</p>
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
                      <p className="text-muted-foreground">{kitchen.kitchen_name} · {lead.setup === "all_setup" ? SETUP_LABEL.all_setup : SETUP_LABEL.food}</p>
                      {lead.menu && (
                        <div className="mt-3 rounded-md bg-secondary/60 p-3">
                          <p className="font-semibold">Requested menu: {lead.menu.headline}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{lead.menu.mealFormat}</p>
                          <ul className="mt-2 space-y-1 text-muted-foreground">
                            {lead.menu.items.map((item: { course: string; name: string }, index: number) => (
                              <li key={`${item.course}-${item.name}-${index}`}><span className="font-medium text-foreground">{item.course}:</span> {item.name}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {lead.assigned_vendor_id === kitchen.id && lead.selected_bid_per_plate ? (
                        <p className="mt-1 font-semibold text-primary">Confirmed booking at {inr(lead.selected_bid_per_plate)}/plate · {inr(kitchenCost(lead.selected_bid_per_plate, lead.guests))} total</p>
                      ) : lead.bid_approval?.vendor_id === kitchen.id && lead.bid_approval.status === "pending_customer" ? (
                        <p className="mt-1 font-semibold text-amber-600">Awaiting customer approval of your bid at {inr(lead.bid_approval.bid_per_plate)}/plate</p>
                      ) : lead.bid_approval?.vendor_id === kitchen.id && lead.bid_approval.status === "declined" ? (
                        <p className="mt-1 font-semibold text-destructive">Customer declined your bid at {inr(lead.bid_approval.bid_per_plate)}/plate</p>
                      ) : listedRateFor(kitchen, lead.setup) == null ? (
                        <p className="mt-1 font-semibold text-muted-foreground">This RFQ is for {lead.setup === "all_setup" ? "All setup" : "food-only"} and your price is for a different setup</p>
                      ) : (
                        <p className="mt-1 font-semibold text-primary">Calculated caterer cost: {inr(kitchenCost(listedRateFor(kitchen, lead.setup) as number, lead.guests))} at {inr(listedRateFor(kitchen, lead.setup) as number)}/plate listed</p>
                      )}
                    </div>
                    {lead.status === "broadcasted" && (
                      <div className="mt-4 flex gap-3">
                        <div className="grid w-full gap-1.5">
                          <Label htmlFor={`bid-${bidKey}`}>Your bid (₹)</Label>
                          <Input
                            id={`bid-${bidKey}`}
                            type="number"
                            inputMode="numeric"
                            min={50}
                            max={5000}
                            step={1}
                            value={bidDrafts[bidKey] ?? ""}
                            onChange={(event) => setBidDrafts((drafts) => ({ ...drafts, [bidKey]: event.target.value }))}
                          />
                        </div>
                        <Button disabled={!Number.isInteger(Number(bidDrafts[bidKey])) || Number(bidDrafts[bidKey]) < 50 || Number(bidDrafts[bidKey]) > 5000} onClick={() => void respondToRfq(lead.id, kitchen.id, "accepted")}>Submit bid</Button>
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