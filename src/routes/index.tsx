import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, BadgeCheck, CalendarCheck, ChefHat, Clock, Quote as QuoteIcon, ShieldCheck, Sparkles, Truck, Users } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { LeadModal } from "@/components/LeadModal";
import { MenuAdvisor } from "@/components/MenuAdvisor";
import { DIETS, EVENT_TYPES, FORMATS, SETUP_LABEL, estimate, estimateDisclosure, inr, type Quote } from "@/lib/pricing";
import { budgetCriteriaSchema, getBudgetEstimate } from "@/lib/mongo-data.functions";
import { usePublicStats, publicStatsQuery } from "@/lib/use-public-stats";
import { useSessionUser } from "@/hooks/use-session";
import type { LeadMenu } from "@/lib/mongo-data.functions";
import { cn } from "@/lib/utils";
import hero from "@/assets/hero.jpg";
import corporate from "@/assets/corporate.jpg";
import kitchen from "@/assets/kitchen.jpg";

export const Route = createFileRoute("/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(publicStatsQuery).catch((error: unknown) => {
      console.error("Public stats unavailable; rendering the page without them", error);
      return null;
    }),
  head: () => ({
    meta: [
      { title: "CaterX — Premium Catering for Offices, Parties & Weddings" },
      { name: "description", content: "Instant price estimates for corporate lunches, house parties and wedding buffets from verified FSSAI caterers." },
      { property: "og:title", content: "CaterX — Premium Catering for Offices, Parties & Weddings" },
      { property: "og:description", content: "Get an instant catering quote for 20–5000 guests in seconds." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const fadeUp = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: 0.6 } };

function Seg<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => onChange(o)}
          className={cn("relative flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors", value === o ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {value === o && <motion.span layoutId={`seg-${options[0]}`} className="absolute inset-0 rounded-lg bg-gradient-brand shadow-elegant" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
          <span className="relative">{o}</span>
        </button>
      ))}
    </div>
  );
}

function Index() {
  const [q, setQ] = useState<Quote>({ guests: 100, eventType: "Corporate Lunch", diet: "Pure Veg", format: "Full Buffet", setup: "food" });
  const [city, setCity] = useState("");
  const [eventDate, setEventDate] = useState("");
  const criteria = { ...q, city: city.trim(), eventDate };
  const criteriaKey = JSON.stringify(criteria);
  const [debouncedCriteriaKey, setDebouncedCriteriaKey] = useState(criteriaKey);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCriteriaKey(criteriaKey), 400);
    return () => clearTimeout(timer);
  }, [criteriaKey]);
  const parsedCriteria = budgetCriteriaSchema.safeParse(criteria);
  const estimateQuery = useQuery({
    queryKey: ["budget-estimate", debouncedCriteriaKey],
    enabled: parsedCriteria.success && criteriaKey === debouncedCriteriaKey,
    queryFn: () => getBudgetEstimate({ data: budgetCriteriaSchema.parse(JSON.parse(debouncedCriteriaKey)) }),
    staleTime: 30_000,
  });
  const estimateLoading = parsedCriteria.success && (criteriaKey !== debouncedCriteriaKey || estimateQuery.isFetching);
  const est = parsedCriteria.success && criteriaKey === debouncedCriteriaKey && !estimateQuery.isError && !estimateLoading
    ? estimateQuery.data ?? estimate(criteria, [])
    : estimate(criteria, []);
  const [open, setOpen] = useState(false);
  const [attachedMenu, setAttachedMenu] = useState<LeadMenu | null>(null);
  const { data: stats } = usePublicStats();
  const { user, ready: sessionReady, sessionError } = useSessionUser();

  return (
    <main>
      {/* HERO */}
      <section className="relative overflow-hidden text-hero-foreground">
        <motion.img src={hero} alt="Elegant Indian catering buffet with pink floral decor" width={1600} height={1104}
          initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ duration: 1.6, ease: "easeOut" }}
          className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-hero" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-[1.05fr_1fr] lg:py-24">
          <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7 }} className="flex flex-col justify-center">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-primary/25 px-3 py-1 text-xs font-semibold backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" />{stats ? `${stats.eventCount}+ events served${stats.cities.length ? ` across ${stats.cities.length} ${stats.cities.length === 1 ? "city" : "cities"}` : ""}` : "Events served across our cities"}
            </span>
            <h1 className="mt-5 text-4xl font-bold leading-[1.08] sm:text-5xl lg:text-6xl">
              Catering that makes every <span className="text-gradient-brand">moment memorable</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg opacity-85">
              Premium bulk catering for offices, house parties and weddings — from verified FSSAI caterers, quoted in seconds.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button size="lg" className="bg-gradient-brand shadow-elegant hover:opacity-90" onClick={() => setOpen(true)}>
                Get my proposal <ArrowRight className="h-4 w-4" />
              </Button>
              <Button size="lg" variant="outline" className="border-hero-foreground/40 bg-hero-foreground/10 text-hero-foreground backdrop-blur hover:bg-hero-foreground/20" onClick={() => document.getElementById("menu-planner")?.scrollIntoView({ behavior: "smooth" })}>
                <Sparkles className="h-4 w-4" /> Plan a menu with AI
              </Button>
              <Button size="lg" variant="outline" className="border-hero-foreground/40 bg-hero-foreground/10 text-hero-foreground backdrop-blur hover:bg-hero-foreground/20" asChild>
                <Link to="/partners"><ChefHat className="h-4 w-4" /> I'm a caterer</Link>
              </Button>
            </div>
            <ul className="mt-8 grid gap-3 text-sm sm:grid-cols-2">
              {[[ShieldCheck, "FSSAI-licensed partners"], [Clock, "Proposal tailored to your event"], [Truck, "Delivery & buffet setup"], [BadgeCheck, "Only 30% deposit to book"]].map(([I, t]) => {
                const Icon = I as typeof ShieldCheck;
                return <li key={t as string} className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" />{t as string}</li>;
              })}
            </ul>
          </motion.div>

          <motion.div id="calculator" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.2 }}
            className="rounded-3xl border border-hero-foreground/20 bg-card/95 p-6 text-card-foreground shadow-elegant backdrop-blur-xl sm:p-8">
            <h2 className="text-2xl font-bold">Instant price estimate</h2>
            <div className="mt-6 space-y-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5"><Label htmlFor="estimate-city">City</Label><Input id="estimate-city" maxLength={60} placeholder="e.g. Noida" value={city} onChange={(event) => setCity(event.target.value)} /></div>
                <div className="grid gap-1.5"><Label htmlFor="estimate-date">Event date</Label><Input id="estimate-date" type="date" min={new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())} value={eventDate} onChange={(event) => setEventDate(event.target.value)} /></div>
              </div>
              <div>
                <div className="mb-3 flex items-center justify-between text-sm font-medium">
                  <span className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> Number of guests</span>
                  <span className="rounded-md bg-secondary px-2 py-0.5 font-semibold text-secondary-foreground">{q.guests} pax</span>
                </div>
                <Slider min={20} max={5000} step={10} value={[q.guests]} onValueChange={([v]) => setQ({ ...q, guests: v ?? 20 })} />
              </div>
              <Group label="Event type"><Seg options={EVENT_TYPES} value={q.eventType} onChange={(v) => setQ({ ...q, eventType: v })} /></Group>
              <Group label="Dietary preference"><Seg options={DIETS} value={q.diet} onChange={(v) => setQ({ ...q, diet: v })} /></Group>
              <Group label="Meal format"><Seg options={FORMATS} value={q.format} onChange={(v) => setQ({ ...q, format: v })} /></Group>
              <div className="flex items-start gap-3 rounded-lg border p-3">
                <Checkbox id="all-setup" className="mt-0.5" checked={q.setup === "all_setup"} onCheckedChange={(checked) => setQ({ ...q, setup: checked === true ? "all_setup" : "food" })} />
                <div className="grid gap-0.5">
                  <Label htmlFor="all-setup" className="cursor-pointer">{SETUP_LABEL.all_setup}</Label>
                  <p className="text-xs text-muted-foreground">
                    {q.setup === "all_setup"
                      ? "Compare rates that include counters and a service boy."
                      : "Compare food-only rates. Tick to include counters and a service boy."}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-secondary p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-secondary-foreground">Estimated budget</p>
                <AnimatePresence mode="wait">
                  <motion.div key={`${est.source}-${est.min}-${est.max}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                    <p className="mt-1 font-display text-2xl font-bold">{est.source === "lowest_rate" ? "From " : ""}{inr(est.min)}{est.min !== est.max ? ` – ${inr(est.max)}` : ""} <span className="text-base font-normal text-muted-foreground">/ plate</span></p>
                    <p className="text-sm text-muted-foreground">Estimated total{est.source === "lowest_rate" ? " from" : ""}: <span className="font-semibold text-foreground">{inr(est.totalMin)}{est.totalMin !== est.totalMax ? ` – ${inr(est.totalMax)}` : ""}</span></p>
                    <p className="mt-1 text-xs text-muted-foreground">{estimateDisclosure(est.source)}</p>
                    {!parsedCriteria.success && <p className="mt-1 text-xs text-muted-foreground">Enter a city and event date to check caterer rates.</p>}
                    {estimateLoading && <p className="mt-1 text-xs text-muted-foreground">Checking caterer rates…</p>}
                    {parsedCriteria.success && estimateQuery.isError && <p className="mt-1 text-xs text-destructive">Could not load caterer rates. Showing the general estimate; please try again.</p>}
                  </motion.div>
                </AnimatePresence>
              </div>
              <Button size="lg" className="w-full bg-gradient-brand shadow-elegant hover:opacity-90" onClick={() => setOpen(true)}>
                Get Instant Custom Proposal
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* VEG-ONLY NOTE */}
      <section className="border-b bg-primary/10">
        <p className="mx-auto max-w-6xl px-4 py-4 text-center text-sm font-semibold">
          🌿 We provide only veg caterers too — separate from non-veg caterers, so veg and non-veg food are never prepared together.
        </p>
      </section>

      {/* STATS */}
      <section className="border-b bg-card">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-8 text-center md:grid-cols-4">
          {[[stats ? `${stats.eventCount}+` : "—", "Events catered"], [stats ? `${stats.kitchenCount}+` : "—", "Partner caterers"], ["Pending", "Average rating"], ["Within 24 hours", "Proposal time"]].map(([n, l], i) => (
            <motion.div key={l} {...fadeUp} transition={{ duration: 0.5, delay: i * 0.08 }}>
              <p className="font-display text-3xl font-bold text-gradient-brand">{n}</p>
              <p className="text-sm text-muted-foreground">{l}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <MenuAdvisor key={user?.id ?? "guest"} signedIn={Boolean(user)} sessionReady={sessionReady} sessionError={sessionError} onApplyRecommendation={(selection, menu) => {
        setQ((current) => ({ ...current, ...selection }));
        setAttachedMenu(menu);
        document.getElementById("calculator")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }} />

      {/* OCCASIONS */}
      <section className="mx-auto max-w-6xl px-4 py-20">
        <motion.div {...fadeUp} className="text-center">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">For clients</p>
          <h2 className="mt-2 text-3xl font-bold sm:text-4xl">Built for every occasion</h2>
        </motion.div>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {[
            [corporate, "Corporate Lunch", "Daily or one-off team meals — packed thalis or office buffets."],
            [hero, "Wedding Buffet", "Multi-cuisine spreads for up to 5,000 guests with live counters."],
            [kitchen, "House Party", "Chef-curated buffets for 20–150 guests, delivered hot."],
          ].map(([img, t, d], i) => (
            <motion.button key={t} {...fadeUp} transition={{ duration: 0.6, delay: i * 0.1 }} whileHover={{ y: -8 }}
              onClick={() => { setQ({ ...q, eventType: t as Quote["eventType"] }); document.getElementById("calculator")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}
              className="group overflow-hidden rounded-3xl border bg-card text-left shadow-sm transition-shadow hover:shadow-elegant">
              <div className="aspect-[4/3] overflow-hidden">
                <img src={img} alt={t} loading="lazy" width={1200} height={912} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
              </div>
              <div className="p-6">
                <h3 className="text-xl font-bold">{t}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{d}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
              </div>
            </motion.button>
          ))}
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="bg-secondary/60 py-20">
        <div className="mx-auto max-w-6xl px-4">
          <motion.h2 {...fadeUp} className="text-center text-3xl font-bold sm:text-4xl">How CaterX works</motion.h2>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-5">
            {[[Sparkles, "1. Enquiry", "Share your guests, date, location and menu preference."], [CalendarCheck, "2. Proposal", "We match a verified caterer and send you a tailored proposal."], [BadgeCheck, "3. Accept", "Review the proposal and accept it to lock your booking."], [ChefHat, "4. Deal", "Pay the 30% advance and confirm the final headcount and menu."], [Truck, "5. Delivery", "Hot food, on time, with buffet setup at your venue."]].map(([I, t, d], i) => {
              const Icon = I as typeof Sparkles;
              return (
                <motion.div key={t as string} {...fadeUp} transition={{ duration: 0.5, delay: i * 0.12 }} className="rounded-3xl bg-card p-7 shadow-sm">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-brand text-primary-foreground shadow-elegant"><Icon className="h-6 w-6" /></span>
                  <h3 className="mt-5 text-xl font-bold">{t as string}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{d as string}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* TESTIMONIAL */}
      <section className="mx-auto max-w-4xl px-4 py-20 text-center">
        <motion.div {...fadeUp}>
          <QuoteIcon className="mx-auto h-10 w-10 text-primary" />
          <p className="mt-6 text-sm font-semibold uppercase tracking-widest text-muted-foreground">Reviews</p>
          <p className="mt-4 font-display text-2xl leading-relaxed sm:text-3xl">See reviews and share your experience.</p>
          <Button className="mt-6" variant="outline" asChild><Link to="/reviews">View reviews</Link></Button>
        </motion.div>
      </section>

      {/* PARTNER CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-20">
        <motion.div {...fadeUp} className="relative overflow-hidden rounded-3xl text-hero-foreground">
          <img src={kitchen} alt="Chefs cooking in a commercial kitchen" loading="lazy" width={1200} height={912} className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-hero" />
          <div className="relative max-w-lg p-10 sm:p-14">
            <p className="text-sm font-semibold uppercase tracking-widest text-primary">For partners</p>
            <h2 className="mt-2 text-3xl font-bold sm:text-4xl">Run a commercial caterer?</h2>
            <p className="mt-3 opacity-85">Get steady bulk orders without spending on marketing. Zero joining fee.</p>
            <Button size="lg" className="mt-6 bg-gradient-brand shadow-elegant hover:opacity-90" asChild>
              <Link to="/partners">Become a partner <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </div>
        </motion.div>
      </section>

      <LeadModal open={open} onOpenChange={setOpen} signedIn={Boolean(user)} sessionReady={sessionReady} sessionError={sessionError} quote={q} est={est} city={city} onCityChange={setCity} eventDate={eventDate} onEventDateChange={setEventDate} menu={attachedMenu} onRemoveMenu={() => setAttachedMenu(null)} />
    </main>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-2 text-sm font-medium">{label}</p>{children}</div>;
}
