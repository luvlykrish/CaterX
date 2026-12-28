import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, Check, ChefHat, Copy, Link2, X, MapPin, Megaphone, Phone, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { estimateDisclosure, inr, kitchenCost, listedRateFor, SETUP_LABEL } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { useSessionUser } from "@/hooks/use-session";
import { getAdminData, deleteRecord, recordCommissionPayment, sendBidToCustomer, sendLeadRfq, reviewVendor as reviewMongoVendor, type SerializedVendor, type SerializedLead } from "@/lib/mongo-data.functions";
import { CommissionLedger } from "@/components/CommissionLedger";
import { ReviewModeration } from "@/components/ReviewModeration";
import { validPortfolioUrl } from "@/lib/portfolio";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Partner Board — CaterX Admin" },
      { name: "description", content: "Manage incoming catering leads and broadcast RFQs to partner caterers." },
      { property: "og:title", content: "Partner Board — CaterX" },
      { property: "og:description", content: "Owner lead management dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Admin,
});

const STATUSES = [
  { v: "new", l: "New Lead", c: "bg-secondary text-secondary-foreground" },
  { v: "broadcasted", l: "Broadcasted", c: "bg-accent text-accent-foreground" },
  { v: "assigned", l: "Caterer Assigned", c: "bg-primary/15 text-primary" },
  { v: "deposit", l: "30% Deposit Paid", c: "bg-amber text-amber-foreground" },
  { v: "completed", l: "Completed", c: "bg-muted text-muted-foreground" },
] as const;
const meta = (v: string) => STATUSES.find((s) => s.v === v) ?? STATUSES[0];
const CONFIRMED_STATUSES = ["assigned", "deposit", "completed"];
const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const matchesCity = (location: string, city: string) => {
  const normalize = (value: string) => ` ${value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const normalizedCity = normalize(city);
  return normalizedCity.trim().length > 0 && normalize(location).includes(normalizedCity);
};

function Admin() {
  const qc = useQueryClient();
  const [tab, setTab] = useState("all");
  const [view, setView] = useState<"leads" | "vendors" | "commissions" | "reviews">("leads");

  const { user, ready } = useSessionUser();
  const role = useQuery({
    queryKey: ["is-admin", user?.id],
    enabled: ready,
    queryFn: async () => user?.role === "admin",
  });
  const adminData = useQuery({
    queryKey: ["admin-data"],
    enabled: role.data === true,
    queryFn: async () => {
      const token = localStorage.getItem("caterx_session_token");
      return getAdminData({ data: { token } }).then((data) => data as { leads: any[]; vendors: any[] });
    },
  });
  const leads = { data: adminData.data?.leads };
  const vendors = { data: adminData.data?.vendors };

  const [vTab, setVTab] = useState<"pending" | "approved" | "rejected">("pending");
  const [ownerEmailDrafts, setOwnerEmailDrafts] = useState<Record<string, string>>({});
  const [fssaiDrafts, setFssaiDrafts] = useState<Record<string, { businessName: string; address: string; category: string; validUntil: string; evidenceUrl: string }>>({});
  const approved = (vendors.data ?? []).filter((v) => v.status === "approved");

  const [rfqVendorIds, setRfqVendorIds] = useState<Record<string, string[]>>({});
  const [paymentReferences, setPaymentReferences] = useState<Record<string, string>>({});

  const remove = async (id: string, kind: "lead" | "vendor") => {
    if (!window.confirm(`Remove this ${kind === "lead" ? "lead" : "partner request"}? It will be retained in the database.`)) return;
    const token = localStorage.getItem("caterx_session_token");
    const result = await deleteRecord({ data: { token, id, kind } }).catch(() => null);
    if (!result?.success) { toast.error("Could not remove record"); return; }
    toast.success("Record removed");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const recordPayment = async (id: string) => {
    const reference = paymentReferences[id]?.trim();
    if (!reference) { toast.error("Enter a verified payment reference"); return; }
    if (!window.confirm("Confirm that the full 10% commission has been received and verified? This releases the customer's contact details to the assigned caterer.")) return;
    const token = localStorage.getItem("caterx_session_token");
    const result = await recordCommissionPayment({ data: { token, id, reference } }).catch(() => null);
    if (!result?.success) { toast.error("Could not record commission payment"); return; }
    toast.success("Commission payment recorded");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const sendToCustomer = async (id: string, vendorId: string) => {
    const token = localStorage.getItem("caterx_session_token");
    try {
      await sendBidToCustomer({ data: { token, id, vendorId } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the bid to the customer"); return;
    }
    toast.success("Bid sent to the customer for approval");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const shareApprovalOnWhatsApp = (l: any) => {
    const digits = String(l.phone).replace(/\D/g, "");
    const number = digits.length === 10 ? `91${digits}` : digits;
    const approval = l.bid_approval;
    const portfolio = validPortfolioUrl(approval.portfolio_url);
    const msg = `Hi ${l.contact_name}, a CaterX partner caterer has quoted ${inr(approval.bid_per_plate)}/plate (${inr(approval.bid_total)} total) for your ${l.guests}-guest event.${portfolio ? `\nView their portfolio: ${portfolio}` : ""}\nApprove or decline it under My Requests: ${window.location.origin}/account`;
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  const reviewVendor = async (id: string, status: "approved" | "rejected" | "pending") => {
    const vendor = vendors.data?.find((item: any) => item.id === id);
    if (status === "approved" && vendor?.fssai_verification_status !== "verified") {
      toast.error("Verify FSSAI details and evidence before approving");
      return;
    }
    const token = localStorage.getItem("caterx_session_token");
    const result = await reviewMongoVendor({ data: { token, id, status } }).catch(() => null);
    if (!result?.success) { toast.error("Update failed"); return; }
    toast.success(status === "approved" ? "Caterer approved" : status === "rejected" ? "Caterer rejected" : "Moved to pending");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const saveOwnerEmail = async (id: string) => {
    const current = vendors.data?.find((vendor) => vendor.id === id);
    const ownerEmail = (ownerEmailDrafts[id] ?? current?.owner_email ?? "").trim().toLowerCase();
    if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) { toast.error("Enter a valid caterer owner's sign-in email"); return; }
    const token = localStorage.getItem("caterx_session_token");
    const result = await reviewMongoVendor({ data: { token, id, status: current?.status ?? "pending", owner_email: ownerEmail || null } }).catch(() => null);
    if (!result?.success) { toast.error("Could not link owner"); return; }
    toast.success(ownerEmail ? "Caterer account linked" : "Caterer account unlinked");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const verifyFssai = async (v: any) => {
    const draft = fssaiDrafts[v.id] ?? {
      businessName: v.fssai_business_name ?? v.kitchen_name ?? "",
      address: v.fssai_address ?? `${v.city}`,
      category: v.fssai_category ?? "",
      validUntil: v.fssai_valid_until ?? "",
      evidenceUrl: v.fssai_evidence_url ?? "",
    };
    if (!draft.businessName.trim() || !draft.address.trim() || !draft.category.trim() || !draft.validUntil || !draft.evidenceUrl.trim()) {
      toast.error("Complete business name, address, category, validity and official evidence first");
      return;
    }
    const token = localStorage.getItem("caterx_session_token");
    const result = await reviewMongoVendor({ data: {
      token,
      id: v.id,
      status: v.status,
      fssai_verification_status: "verified",
      fssai_business_name: draft.businessName.trim(),
      fssai_address: draft.address.trim(),
      fssai_category: draft.category.trim(),
      fssai_valid_until: draft.validUntil,
      fssai_evidence_url: draft.evidenceUrl.trim(),
    } }).catch(() => null);
    if (!result?.success) { toast.error("Could not save FSSAI verification"); return; }
    toast.success("FSSAI details verified and evidence saved");
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  const sendRfqToKitchens = async (leadId: string) => {
    const vendorIds = rfqVendorIds[leadId] ?? [];
    if (!vendorIds.length) { toast.error("Select at least one verified caterer"); return; }
    const token = localStorage.getItem("caterx_session_token");
    const result = await sendLeadRfq({ data: { token, leadId, vendorIds } }).catch(() => null);
    if (!result?.success) { toast.error("Could not send RFQ"); return; }
    toast.success(`RFQ sent to ${result.invitedVendorIds.length} caterer(s)`);
    qc.invalidateQueries({ queryKey: ["admin-data"] });
  };

  if (role.isLoading) return <p className="p-10 text-center text-muted-foreground">Loading…</p>;
  if (!role.data) return (
    <main className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-3xl font-semibold">Owner access only</h1>
      <p className="mt-2 text-muted-foreground">This account doesn't have owner permissions.</p>
    </main>
  );

  const list = (leads.data ?? []).filter((l) => tab === "all" || l.status === tab);
  const pipeline = (leads.data ?? []).reduce((s, l) => s + (l.price_min != null && l.price_max != null ? Math.round(((l.price_min + l.price_max) / 2) * l.guests) : 0), 0);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Partner Board</h1>
          <p className="text-muted-foreground">{leads.data?.length ?? 0} leads · estimated pipeline {inr(pipeline)} (excludes leads needing quotes)</p>
        </div>
        <Tabs value={view} onValueChange={(v) => setView(v as "leads" | "vendors" | "commissions" | "reviews")}>
          <TabsList><TabsTrigger value="leads">Leads</TabsTrigger><TabsTrigger value="vendors">Caterers{(vendors.data ?? []).some((v) => v.status === "pending") && <span className="ml-1.5 rounded-full bg-amber px-1.5 text-[10px] text-amber-foreground">{(vendors.data ?? []).filter((v) => v.status === "pending").length}</span>}</TabsTrigger><TabsTrigger value="commissions">Commissions</TabsTrigger><TabsTrigger value="reviews">Reviews</TabsTrigger></TabsList>
        </Tabs>
      </div>

      {view === "commissions" && <CommissionLedger />}
      {view === "reviews" && <ReviewModeration />}
      {(view === "leads" || view === "vendors") && <AnimatePresence mode="wait">
        {view === "leads" ? (
          <motion.div key="leads" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <div className="mt-6 flex gap-2 overflow-x-auto pb-2">
              {[{ v: "all", l: "All" }, ...STATUSES].map((s) => (
                <button key={s.v} onClick={() => setTab(s.v)} className={cn("whitespace-nowrap rounded-full border px-3 py-1.5 text-sm", tab === s.v ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
                  {s.l}
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {list.map((l) => {
                const m = meta(l.status);
                const assignedVendor = (vendors.data ?? []).find((vendor) => vendor.id === l.assigned_vendor_id);
                const eligible = approved.filter((v) => v.fssai_verification_status === "verified" && validPortfolioUrl(v.portfolio_url) && listedRateFor(v, l.setup) != null);
                const local = eligible.filter((v) => matchesCity(l.location, v.city));
                const other = eligible.filter((v) => !matchesCity(l.location, v.city));
                const vendorOption = (v: SerializedVendor) => (
                  <label key={v.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={(rfqVendorIds[l.id] ?? []).includes(v.id)} onChange={(e) => setRfqVendorIds((drafts) => ({ ...drafts, [l.id]: e.target.checked ? [...(drafts[l.id] ?? []), v.id] : (drafts[l.id] ?? []).filter((id) => id !== v.id) }))} />
                    {v.kitchen_name} · {v.city}
                  </label>
                );
                return (
                  <motion.div layout key={l.id} className="flex flex-col rounded-2xl border bg-card p-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{l.contact_name}</p>
                        <p className="text-xs text-muted-foreground">{l.business_name ?? "Private"} · {l.event_type}</p>
                      </div>
                      <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", m.c)}>{m.l}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <Info icon={Users} v={`${l.guests} pax`} />
                      <Info icon={CalendarDays} v={fmtDate(l.event_date)} />
                      <Info icon={MapPin} v={l.location} className="col-span-2" />
                      <Info icon={Phone} v={l.phone} className="col-span-2" />
                    </div>
                    <div className="mt-4 rounded-lg bg-muted p-3 text-sm">
                      <p className="text-xs text-muted-foreground">{l.diet} · {l.meal_format} · {SETUP_LABEL[l.setup === "all_setup" ? "all_setup" : "food"]}</p>
                      {l.menu && (
                        <div className="mt-2 rounded-md border border-border bg-background p-2">
                          <p className="text-xs font-medium">🥘 Requested menu: {l.menu.headline}</p>
                          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                            {l.menu.items.map((item: { course: string; name: string }, i: number) => (
                              <li key={i}><b>{item.course}:</b> {item.name}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="mt-1 grid gap-1">
                        <span>Retail estimate <b>{l.price_min != null && l.price_max != null ? `${l.price_estimate_source === "lowest_rate" ? "From " : ""}${inr(l.price_min)}${l.price_min !== l.price_max ? `–${inr(l.price_max)}` : ""}/plate` : "Quote needed"}</b></span>
                        {l.price_estimate_source && <span className="text-xs text-muted-foreground">{estimateDisclosure(l.price_estimate_source)}</span>}
                        <span className="text-primary">Caterer cost {l.selected_bid_per_plate
                          ? <b>{inr(l.selected_bid_per_plate)} / plate · {inr(l.kitchen_cost)} total</b>
                          : assignedVendor
                            ? (listedRateFor(assignedVendor, l.setup) == null
                                ? <b>No rate set for this setup</b>
                                : <b>{inr(listedRateFor(assignedVendor, l.setup) as number)}/plate · {inr(kitchenCost(listedRateFor(assignedVendor, l.setup) as number, l.guests))} total</b>)
                            : <b>Waiting for accepted caterer bids</b>}</span>
                        {l.commission_amount != null && <span>Commission ({l.commission_percent}%): <b>{inr(l.commission_amount)}</b> · {l.settlement_status ?? "pending"}</span>}
                        {l.settlement_status === "paid" && <span>Verified payment: {l.commission_payment_reference} · {l.commission_verified_by}</span>}
                      </div>
                    </div>
                    {l.assigned_vendor_id && l.bid_approval?.status === "approved" && l.settlement_status === "pending" && (
                      <div className="mt-3 grid gap-2 rounded-lg border p-3">
                        <p className="text-sm">Verify receipt of the full 10% commission before releasing the customer's contact details.</p>
                        <Input aria-label="Commission payment reference" placeholder="Payment reference" value={paymentReferences[l.id] ?? ""} onChange={(e) => setPaymentReferences((drafts) => ({ ...drafts, [l.id]: e.target.value }))} />
                        <Button size="sm" onClick={() => void recordPayment(l.id)}>Record verified payment</Button>
                      </div>
                    )}
                    <div className="mt-4 grid gap-3 rounded-lg border p-3">
                      <p className="text-sm font-semibold">Send RFQ to verified caterers with a portfolio link</p>
                      {local.length ? local.map(vendorOption) : <p className="text-xs text-muted-foreground">No matching local caterers for this location and setup.</p>}
                      {other.length > 0 && <details><summary className="cursor-pointer text-sm">Caterers in other locations ({other.length})</summary><div className="mt-2 grid gap-2">{other.map(vendorOption)}</div></details>}
                      <Button size="sm" variant="outline" disabled={CONFIRMED_STATUSES.includes(l.status) || !(rfqVendorIds[l.id]?.length)} onClick={() => void sendRfqToKitchens(l.id)}><Megaphone className="h-4 w-4" /> Send RFQ</Button>
                    </div>
                    <div className="mt-3 grid gap-2 rounded-lg border p-3">
                      <p className="text-sm font-semibold">Caterer responses</p>
                      {(l.vendor_bids ?? []).filter((bid: NonNullable<SerializedLead["vendor_bids"]>[number]) => bid.response === "declined").map((bid: NonNullable<SerializedLead["vendor_bids"]>[number]) => <p key={bid.vendor_id} className="text-sm">{bid.kitchen_name}: Declined · {new Date(bid.responded_at).toLocaleString("en-IN")}</p>)}
                      {(l.vendor_bids ?? []).filter((bid: any) => bid.response === "accepted").length === 0 ? (
                        <p className="text-xs text-muted-foreground">Waiting for caterer acceptance and bids.</p>
                      ) : (l.vendor_bids ?? []).filter((bid: any) => bid.response === "accepted").map((bid: any) => {
                        const bidVendor = vendors.data?.find((v: any) => v.id === bid.vendor_id);
                        const listedRate = bidVendor ? (listedRateFor(bidVendor, l.setup) ?? undefined) : undefined;
                        const approval = l.bid_approval?.vendor_id === bid.vendor_id ? l.bid_approval : null;
                        const confirmed = CONFIRMED_STATUSES.includes(l.status);
                        const awaitingCustomer = approval?.status === "pending_customer";
                        return (
                          <div key={bid.vendor_id} className="flex items-center justify-between gap-2 rounded-lg bg-primary/10 px-3 py-2 text-sm">
                            <span>
                              <b>{bid.kitchen_name}</b><br />
                              <span className="text-muted-foreground">{inr(bid.bid_per_plate)} / plate · listed {inr(listedRate ?? 0)} · {inr(bid.bid_total)} total</span>
                              {approval && <span className="block text-xs font-semibold text-primary">Customer approval: {approval.status.replace("_", " ")}</span>}
                            </span>
                              <span className="flex flex-col gap-1">
                                <Button size="sm" variant="outline" disabled={confirmed || awaitingCustomer} onClick={() => void sendToCustomer(l.id, bid.vendor_id)}>
                                  {approval?.status === "declined" ? "Resend to customer" : "Send to customer"}
                                </Button>
                                <Button size="sm" variant="outline" disabled={!awaitingCustomer} onClick={() => shareApprovalOnWhatsApp(l)}>
                                  <Megaphone className="h-4 w-4" /> WhatsApp link
                                </Button>
                              </span>
                          </div>
                        );
                      })}
                    </div>
                    {l.assigned_vendor_id && <p className="mt-2 text-xs text-primary">Caterer confirmed{l.bid_approval?.status === "approved" ? " after customer approval" : ""}.</p>}
                    {!l.user_id && <p className="mt-2 text-xs text-destructive">Guest request: the customer must submit a new request while signed in to approve a bid.</p>}
                    <Button className="mt-2" size="sm" variant="outline" onClick={() => void remove(l.id, "lead")}>Remove lead</Button>
                  </motion.div>
                );
              })}
              {list.length === 0 && <p className="col-span-full py-10 text-center text-muted-foreground">No leads in this stage.</p>}
            </div>
          </motion.div>
        ) : (
          <motion.div key="vendors" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <div className="mt-6 flex gap-2">
              {(["pending", "approved", "rejected"] as const).map((s) => (
                <button key={s} onClick={() => setVTab(s)} className={cn("rounded-full border px-3 py-1.5 text-sm capitalize", vTab === s ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
                  {s} ({(vendors.data ?? []).filter((v) => v.status === s).length})
                </button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {(vendors.data ?? []).filter((v) => v.status === vTab).map((v) => (
                <motion.div layout key={v.id} className="flex flex-col rounded-2xl border bg-card p-5">
                  <ChefHat className="h-6 w-6 text-primary" />
                  <p className="mt-3 font-semibold">{v.kitchen_name}</p>
                  <Button className="mt-2" size="sm" variant="outline" onClick={() => void remove(v.id, "vendor")}>Remove partner request</Button>
                  <p className="text-sm text-muted-foreground">{v.city} · FSSAI {v.fssai}</p>
                  <div className="mt-3 rounded-lg border bg-muted/30 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">FSSAI verification</p>
                      <span className={cn("rounded-full px-2 py-1 text-xs font-semibold", v.fssai_verification_status === "verified" ? "bg-primary/10 text-primary" : "bg-amber/20 text-amber-foreground")}> 
                        {v.fssai_verification_status === "verified" ? "Verified" : v.fssai_verification_status === "rejected" ? "Rejected" : "Pending"}
                      </span>
                    </div>
                    <a className="text-xs text-primary underline" href="https://foscos.fssai.gov.in/" target="_blank" rel="noreferrer">Open official FoSCoS verification</a>
                    <div className="mt-3 grid gap-2">
                      <Input placeholder="Verified business name" value={fssaiDrafts[v.id]?.businessName ?? v.fssai_business_name ?? v.kitchen_name ?? ""} onChange={(e) => setFssaiDrafts((d) => ({ ...d, [v.id]: { businessName: e.target.value, address: d[v.id]?.address ?? v.fssai_address ?? v.city ?? "", category: d[v.id]?.category ?? v.fssai_category ?? "", validUntil: d[v.id]?.validUntil ?? v.fssai_valid_until ?? "", evidenceUrl: d[v.id]?.evidenceUrl ?? v.fssai_evidence_url ?? "" } }))} />
                      <Input placeholder="Verified address" value={fssaiDrafts[v.id]?.address ?? v.fssai_address ?? ""} onChange={(e) => setFssaiDrafts((d) => ({ ...d, [v.id]: { businessName: d[v.id]?.businessName ?? v.fssai_business_name ?? v.kitchen_name ?? "", address: e.target.value, category: d[v.id]?.category ?? v.fssai_category ?? "", validUntil: d[v.id]?.validUntil ?? v.fssai_valid_until ?? "", evidenceUrl: d[v.id]?.evidenceUrl ?? v.fssai_evidence_url ?? "" } }))} />
                      <Input placeholder="Licence category" value={fssaiDrafts[v.id]?.category ?? v.fssai_category ?? ""} onChange={(e) => setFssaiDrafts((d) => ({ ...d, [v.id]: { businessName: d[v.id]?.businessName ?? v.fssai_business_name ?? v.kitchen_name ?? "", address: d[v.id]?.address ?? v.fssai_address ?? v.city ?? "", category: e.target.value, validUntil: d[v.id]?.validUntil ?? v.fssai_valid_until ?? "", evidenceUrl: d[v.id]?.evidenceUrl ?? v.fssai_evidence_url ?? "" } }))} />
                      <Input type="date" aria-label="FSSAI licence validity" value={fssaiDrafts[v.id]?.validUntil ?? v.fssai_valid_until ?? ""} onChange={(e) => setFssaiDrafts((d) => ({ ...d, [v.id]: { businessName: d[v.id]?.businessName ?? v.fssai_business_name ?? v.kitchen_name ?? "", address: d[v.id]?.address ?? v.fssai_address ?? v.city ?? "", category: d[v.id]?.category ?? v.fssai_category ?? "", validUntil: e.target.value, evidenceUrl: d[v.id]?.evidenceUrl ?? v.fssai_evidence_url ?? "" } }))} />
                      <Input type="url" placeholder="Official result / QR evidence URL" value={fssaiDrafts[v.id]?.evidenceUrl ?? v.fssai_evidence_url ?? ""} onChange={(e) => setFssaiDrafts((d) => ({ ...d, [v.id]: { businessName: d[v.id]?.businessName ?? v.fssai_business_name ?? v.kitchen_name ?? "", address: d[v.id]?.address ?? v.fssai_address ?? v.city ?? "", category: d[v.id]?.category ?? v.fssai_category ?? "", validUntil: d[v.id]?.validUntil ?? v.fssai_valid_until ?? "", evidenceUrl: e.target.value } }))} />
                      <Button size="sm" variant="outline" onClick={() => verifyFssai(v)}><Check className="h-4 w-4" /> Save verified FSSAI evidence</Button>
                    </div>
                    {v.fssai_verified_at && <p className="mt-2 text-xs text-muted-foreground">Verified {new Date(v.fssai_verified_at).toLocaleDateString("en-IN")} by {v.fssai_verified_by}</p>}
                  </div>
                  <div className="mt-4 flex gap-2">
                    {v.status !== "approved" && <Button size="sm" className="flex-1" onClick={() => reviewVendor(v.id, "approved")}><Check className="h-4 w-4" /> Approve</Button>}
                    {v.status !== "rejected" && <Button size="sm" variant="outline" className="flex-1" onClick={() => reviewVendor(v.id, "rejected")}><X className="h-4 w-4" /> Reject</Button>}
                  </div>
                  {v.status === "approved" && (
                    <div className="mt-4">
                      <Button size="sm" variant="outline" className="w-full" onClick={() => setFssaiDrafts((drafts) => ({ ...drafts, [v.id]: {
                        businessName: v.fssai_business_name ?? v.kitchen_name ?? "",
                        address: v.fssai_address ?? `${v.city}`,
                        category: v.fssai_category ?? "",
                        validUntil: v.fssai_valid_until ?? "",
                        evidenceUrl: v.fssai_evidence_url ?? "",
                      } }))}>
                        <Link2 className="h-4 w-4" /> FSSAI Compare & Verify
                      </Button>
                    </div>
                  )}
                </motion.div>
              ))}
              {(vendors.data ?? []).filter((v) => v.status === vTab).length === 0 && <p className="col-span-full py-10 text-center text-muted-foreground">No {vTab} caterers.</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>}
    </main>
  );
}

function Info({ icon: Icon, v, className }: { icon: typeof Users; v: string; className?: string }) {
  return <span className={cn("flex items-center gap-2 truncate", className)}><Icon className="h-4 w-4 shrink-0 text-muted-foreground" />{v}</span>;
}
