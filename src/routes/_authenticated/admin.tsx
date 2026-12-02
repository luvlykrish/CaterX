import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, Check, ChefHat, Copy, Link2, X, MapPin, Megaphone, Phone, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { inr, kitchenCost } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Partner Board — CaterX Admin" },
      { name: "description", content: "Manage incoming catering leads and broadcast RFQs to partner kitchens." },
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
  { v: "assigned", l: "Vendor Assigned", c: "bg-primary/15 text-primary" },
  { v: "deposit", l: "30% Deposit Paid", c: "bg-amber text-amber-foreground" },
  { v: "completed", l: "Completed", c: "bg-muted text-muted-foreground" },
] as const;
const meta = (v: string) => STATUSES.find((s) => s.v === v) ?? STATUSES[0];
const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Admin() {
  const qc = useQueryClient();
  const [tab, setTab] = useState("all");
  const [view, setView] = useState<"leads" | "vendors">("leads");

  const role = useQuery({
    queryKey: ["is-admin"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", u.user!.id).eq("role", "admin");
      return (data?.length ?? 0) > 0;
    },
  });
  const leads = useQuery({
    queryKey: ["leads"],
    enabled: role.data === true,
    queryFn: async () => {
      const { data, error } = await supabase.from("leads").select("*").order("event_date");
      if (error) throw error;
      return data;
    },
  });
  const vendors = useQuery({
    queryKey: ["vendors"],
    enabled: role.data === true,
    queryFn: async () => (await supabase.from("vendors").select("*").order("created_at", { ascending: false })).data ?? [],
  });

  const [vTab, setVTab] = useState<"pending" | "approved" | "rejected">("pending");
  const [ownerEmailDrafts, setOwnerEmailDrafts] = useState<Record<string, string>>({});
  const approved = (vendors.data ?? []).filter((v) => v.status === "approved");

  const setStatus = async (id: string, status: string) => {
    const lead = leads.data?.find((l) => l.id === id);
    if (status === "assigned" && !lead?.assigned_vendor_id) { toast.error("Pick a kitchen in 'Assign kitchen' first"); return; }
    const patch = status === "new" || status === "broadcasted" ? { status, assigned_vendor_id: null } : { status };
    const { error } = await supabase.from("leads").update(patch).eq("id", id);
    if (error) { toast.error("Update failed: " + error.message); return; }
    toast.success("Status updated");
    qc.invalidateQueries({ queryKey: ["leads"] });
  };

  const assign = async (id: string, vendorId: string) => {
    const { error } = await supabase.from("leads").update({ assigned_vendor_id: vendorId, status: "assigned" }).eq("id", id);
    if (error) { toast.error("Assign failed: " + error.message); return; }
    toast.success(`Assigned to ${approved.find((v) => v.id === vendorId)?.kitchen_name}`);
    qc.invalidateQueries({ queryKey: ["leads"] });
  };

  const reviewVendor = async (id: string, status: "approved" | "rejected" | "pending") => {
    const { error } = await supabase.from("vendors").update({ status }).eq("id", id);
    if (error) { toast.error("Update failed: " + error.message); return; }
    toast.success(status === "approved" ? "Kitchen approved" : status === "rejected" ? "Kitchen rejected" : "Moved to pending");
    qc.invalidateQueries({ queryKey: ["vendors"] });
  };

  const saveOwnerEmail = async (id: string) => {
    const current = vendors.data?.find((vendor) => vendor.id === id);
    const ownerEmail = (ownerEmailDrafts[id] ?? current?.owner_email ?? "").trim().toLowerCase();
    if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
      toast.error("Enter a valid kitchen owner's sign-in email");
      return;
    }
    const { error } = await supabase.from("vendors").update({ owner_email: ownerEmail || null }).eq("id", id);
    if (error) { toast.error("Could not link owner: " + error.message); return; }
    toast.success(ownerEmail ? "Kitchen account linked" : "Kitchen account unlinked");
    qc.invalidateQueries({ queryKey: ["vendors"] });
  };

  const broadcast = async (l: NonNullable<typeof leads.data>[number]) => {
    const msg = `🍽️ New Order: ${l.guests} Pax ${l.diet === "Pure Veg" ? "Veg" : "Non-Veg"} ${l.meal_format} (${l.event_type}) on ${fmtDate(l.event_date)}.\n📍 ${l.location}\n💰 Your current CaterX kitchen rate will be used. Review your rate in the kitchen dashboard before accepting.\nReply YES to accept.`;
    await navigator.clipboard.writeText(msg).catch(() => {});
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
    toast.success("RFQ copied & opened in WhatsApp");
    if (l.status === "new") setStatus(l.id, "broadcasted");
  };

  if (role.isLoading) return <p className="p-10 text-center text-muted-foreground">Loading…</p>;
  if (!role.data) return (
    <main className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-3xl font-semibold">Owner access only</h1>
      <p className="mt-2 text-muted-foreground">This account doesn't have owner permissions.</p>
    </main>
  );

  const list = (leads.data ?? []).filter((l) => tab === "all" || l.status === tab);
  const pipeline = (leads.data ?? []).reduce((s, l) => s + Math.round(((l.price_min + l.price_max) / 2) * l.guests), 0);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Partner Board</h1>
          <p className="text-muted-foreground">{leads.data?.length ?? 0} leads · pipeline {inr(pipeline)}</p>
        </div>
        <Tabs value={view} onValueChange={(v) => setView(v as "leads" | "vendors")}>
          <TabsList><TabsTrigger value="leads">Leads</TabsTrigger><TabsTrigger value="vendors">Kitchens{(vendors.data ?? []).some((v) => v.status === "pending") && <span className="ml-1.5 rounded-full bg-amber px-1.5 text-[10px] text-amber-foreground">{(vendors.data ?? []).filter((v) => v.status === "pending").length}</span>}</TabsTrigger></TabsList>
        </Tabs>
      </div>

      <AnimatePresence mode="wait">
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
                      <p className="text-xs text-muted-foreground">{l.diet} · {l.meal_format}</p>
                      <div className="mt-1 grid gap-1">
                        <span>Retail estimate <b>{inr(l.price_min)}–{inr(l.price_max)}</b>/plate</span>
                        <span className="text-primary">Kitchen cost {assignedVendor
                          ? <b>{inr(assignedVendor.price_per_plate)}/plate · {inr(kitchenCost(assignedVendor.price_per_plate, l.guests))} total</b>
                          : <b>Assign a kitchen to calculate</b>}</span>
                      </div>
                    </div>
                    <div className="mt-4">
                      <Select value={l.assigned_vendor_id ?? ""} onValueChange={(v) => assign(l.id, v)}>
                        <SelectTrigger><SelectValue placeholder={approved.length ? "Assign kitchen…" : "No approved kitchens yet"} /></SelectTrigger>
                        <SelectContent>
                          {approved.map((v) => <SelectItem key={v.id} value={v.id}>{v.kitchen_name} · {v.city} · {inr(v.price_per_plate)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      {l.assigned_vendor_id && !approved.some((v) => v.id === l.assigned_vendor_id) && <p className="mt-1 text-xs text-destructive">Assigned kitchen is no longer approved.</p>}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" className="flex-1 bg-amber text-amber-foreground hover:bg-amber/90" onClick={() => broadcast(l)}>
                        <Megaphone className="h-4 w-4" /> Auto-Broadcast RFQ
                      </Button>
                      <Select value={l.status} onValueChange={(v) => setStatus(l.id, v)}>
                        <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
                        <SelectContent>{STATUSES.map((s) => <SelectItem key={s.v} value={s.v}>{s.l}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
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
                  <p className="text-sm text-muted-foreground">{v.city} · FSSAI {v.fssai}</p>
                  <div className="mt-3 flex justify-between text-sm"><span>{v.capacity} plates/day</span><b>{inr(v.price_per_plate)}/plate</b></div>
                  {v.phone && <button className="mt-3 flex items-center gap-1 text-xs text-primary" onClick={() => { navigator.clipboard.writeText(v.phone ?? ""); toast.success("Copied"); }}><Copy className="h-3 w-3" />{v.phone}</button>}
                  <div className="mt-4 grid gap-2">
                    <Input
                      type="email"
                      aria-label={`Kitchen account email for ${v.kitchen_name}`}
                      placeholder="Kitchen owner's sign-in email"
                      value={ownerEmailDrafts[v.id] ?? v.owner_email ?? ""}
                      onChange={(event) => setOwnerEmailDrafts((drafts) => ({ ...drafts, [v.id]: event.target.value }))}
                    />
                    <Button size="sm" variant="outline" onClick={() => saveOwnerEmail(v.id)}><Link2 className="h-4 w-4" />Save kitchen account</Button>
                  </div>
                  <div className="mt-4 flex gap-2">
                    {v.status !== "approved" && <Button size="sm" className="flex-1" onClick={() => reviewVendor(v.id, "approved")}><Check className="h-4 w-4" /> Approve</Button>}
                    {v.status !== "rejected" && <Button size="sm" variant="outline" className="flex-1" onClick={() => reviewVendor(v.id, "rejected")}><X className="h-4 w-4" /> Reject</Button>}
                  </div>
                </motion.div>
              ))}
              {(vendors.data ?? []).filter((v) => v.status === vTab).length === 0 && <p className="col-span-full py-10 text-center text-muted-foreground">No {vTab} kitchens.</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function Info({ icon: Icon, v, className }: { icon: typeof Users; v: string; className?: string }) {
  return <span className={cn("flex items-center gap-2 truncate", className)}><Icon className="h-4 w-4 shrink-0 text-muted-foreground" />{v}</span>;
}
