import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, ChefHat, Copy, MapPin, Megaphone, Phone, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { inr, payoutFor } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Partner Board — CaterConnect Admin" },
      { name: "description", content: "Manage incoming catering leads and broadcast RFQs to partner kitchens." },
      { property: "og:title", content: "Partner Board — CaterConnect" },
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

  const setStatus = async (id: string, status: string) => {
    const { error } = await supabase.from("leads").update({ status }).eq("id", id);
    if (error) { toast.error("Update failed"); return; }
    qc.invalidateQueries({ queryKey: ["leads"] });
  };

  const broadcast = async (l: NonNullable<typeof leads.data>[number]) => {
    const msg = `🍽️ New Order: ${l.guests} Pax ${l.diet === "Pure Veg" ? "Veg" : "Non-Veg"} ${l.meal_format} (${l.event_type}) on ${fmtDate(l.event_date)}.\n📍 ${l.location}\n💰 Target Payout: ${inr(payoutFor(l.price_min))}/plate\nReply YES to accept.`;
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
          <TabsList><TabsTrigger value="leads">Leads</TabsTrigger><TabsTrigger value="vendors">Kitchens ({vendors.data?.length ?? 0})</TabsTrigger></TabsList>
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
                      <div className="mt-1 flex justify-between">
                        <span>Retail <b>{inr(l.price_min)}–{inr(l.price_max)}</b></span>
                        <span className="text-primary">Payout <b>{inr(payoutFor(l.price_min))}</b></span>
                      </div>
                    </div>
                    <div className="mt-4 flex gap-2">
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
          <motion.div key="vendors" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="mt-6 grid gap-4 md:grid-cols-3">
            {(vendors.data ?? []).map((v) => (
              <div key={v.id} className="rounded-2xl border bg-card p-5">
                <ChefHat className="h-6 w-6 text-primary" />
                <p className="mt-3 font-semibold">{v.kitchen_name}</p>
                <p className="text-sm text-muted-foreground">{v.city} · FSSAI {v.fssai}</p>
                <div className="mt-3 flex justify-between text-sm"><span>{v.capacity} plates/day</span><b>{inr(v.price_per_plate)}/plate</b></div>
                {v.phone && <button className="mt-3 flex items-center gap-1 text-xs text-primary" onClick={() => { navigator.clipboard.writeText(v.phone!); toast.success("Copied"); }}><Copy className="h-3 w-3" />{v.phone}</button>}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function Info({ icon: Icon, v, className }: { icon: typeof Users; v: string; className?: string }) {
  return <span className={cn("flex items-center gap-2 truncate", className)}><Icon className="h-4 w-4 shrink-0 text-muted-foreground" />{v}</span>;
}
