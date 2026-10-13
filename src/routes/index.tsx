import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgeCheck, Building2, Clock, PartyPopper, ShieldCheck, Sparkles, Truck, Users, UtensilsCrossed } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { LeadModal } from "@/components/LeadModal";
import { DIETS, EVENT_TYPES, FORMATS, estimate, inr, type Quote } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CaterConnect — Bulk Catering for Offices & Events" },
      { name: "description", content: "Instant price estimates for corporate lunches, house parties and wedding buffets from verified FSSAI kitchens." },
      { property: "og:title", content: "CaterConnect — Bulk Catering for Offices & Events" },
      { property: "og:description", content: "Get an instant catering quote for 20–500 guests in seconds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Seg<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2 rounded-xl bg-muted p-1">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={cn("relative flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors", value === o ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {value === o && <motion.span layoutId={`seg-${options[0]}`} className="absolute inset-0 rounded-lg bg-primary" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
          <span className="relative">{o}</span>
        </button>
      ))}
    </div>
  );
}

function Index() {
  const [q, setQ] = useState<Quote>({ guests: 100, eventType: "Corporate Lunch", diet: "Pure Veg", format: "Full Buffet" });
  const est = useMemo(() => estimate(q), [q]);
  const [open, setOpen] = useState(false);

  return (
    <main>
      <section className="bg-hero text-hero-foreground">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
          <div className="flex flex-col justify-center">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-amber/20 px-3 py-1 text-xs font-semibold text-amber">
              <Sparkles className="h-3.5 w-3.5" /> 1,200+ events served across 8 cities
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-tight sm:text-5xl lg:text-6xl">
              Premium Bulk Catering for Corporate Offices &amp; Private Events
            </h1>
            <p className="mt-5 max-w-lg text-lg opacity-80">
              Verified FSSAI kitchens, transparent per-plate pricing and on-time delivery — quoted in seconds, confirmed in two hours.
            </p>
            <ul className="mt-8 grid gap-3 text-sm sm:grid-cols-2">
              {[[ShieldCheck, "FSSAI-licensed partners"], [Clock, "Proposal in under 2 hours"], [Truck, "Delivery & buffet setup"], [BadgeCheck, "Only 30% deposit to book"]].map(([I, t]) => {
                const Icon = I as typeof ShieldCheck;
                return <li key={t as string} className="flex items-center gap-2"><Icon className="h-4 w-4 text-amber" />{t as string}</li>;
              })}
            </ul>
          </div>

          <div className="rounded-2xl bg-card p-6 text-card-foreground shadow-elegant sm:p-8">
            <h2 className="text-2xl font-semibold">Instant price estimate</h2>
            <div className="mt-6 space-y-6">
              <div>
                <div className="mb-3 flex items-center justify-between text-sm font-medium">
                  <span className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Number of guests</span>
                  <span className="rounded-md bg-secondary px-2 py-0.5 font-semibold text-secondary-foreground">{q.guests} pax</span>
                </div>
                <Slider min={20} max={500} step={10} value={[q.guests]} onValueChange={([v]) => setQ({ ...q, guests: v ?? 20 })} />
              </div>
              <Group label="Event type"><Seg options={EVENT_TYPES} value={q.eventType} onChange={(v) => setQ({ ...q, eventType: v })} /></Group>
              <Group label="Dietary preference"><Seg options={DIETS} value={q.diet} onChange={(v) => setQ({ ...q, diet: v })} /></Group>
              <Group label="Meal format"><Seg options={FORMATS} value={q.format} onChange={(v) => setQ({ ...q, format: v })} /></Group>

              <div className="rounded-xl border border-amber/30 bg-accent p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-accent-foreground">Estimated budget</p>
                <AnimatePresence mode="wait">
                  <motion.div key={`${est.min}-${est.total}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                    <p className="mt-1 font-display text-2xl font-semibold">{inr(est.min)} – {inr(est.max)} <span className="text-base font-normal text-muted-foreground">/ plate</span></p>
                    <p className="text-sm text-muted-foreground">Total: <span className="font-semibold text-foreground">~{inr(est.total)}</span></p>
                  </motion.div>
                </AnimatePresence>
              </div>
              <Button size="lg" className="w-full bg-amber text-amber-foreground hover:bg-amber/90" onClick={() => setOpen(true)}>
                Get Instant Custom Proposal
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-3xl font-semibold">Built for every occasion</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            [Building2, "Corporate Lunch", "Daily or one-off team meals, individually packed thali boxes or office buffets."],
            [PartyPopper, "House Party", "Chef-curated buffets for 20–150 guests, delivered hot with chafing dishes."],
            [UtensilsCrossed, "Wedding Buffet", "Multi-cuisine spreads for up to 500 guests with live counters and service staff."],
          ].map(([I, t, d]) => {
            const Icon = I as typeof Building2;
            return (
              <div key={t as string} className="rounded-2xl border bg-card p-6">
                <Icon className="h-7 w-7 text-primary" />
                <h3 className="mt-4 text-xl font-semibold">{t as string}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{d as string}</p>
              </div>
            );
          })}
        </div>
        <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl bg-secondary p-8 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-2xl font-semibold text-secondary-foreground">Run a commercial kitchen?</h3>
            <p className="text-sm text-muted-foreground">Get steady bulk orders without spending on marketing.</p>
          </div>
          <Button asChild><Link to="/partners">Become a partner</Link></Button>
        </div>
      </section>

      <LeadModal open={open} onOpenChange={setOpen} quote={q} est={est} />
    </main>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-2 text-sm font-medium">{label}</p>{children}</div>;
}
