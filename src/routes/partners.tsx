import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, IndianRupee, Loader2, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";
import { createVendor } from "@/lib/mongo-data.functions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { useSessionUser } from "@/hooks/use-session";
import kitchen from "@/assets/kitchen.jpg";

export const Route = createFileRoute("/partners")({
  head: () => ({
    meta: [
      { title: "Partner With CaterX — Grow Your Commercial Caterer" },
      { name: "description", content: "Get bulk corporate and event orders for your FSSAI-licensed caterer. Sign up in 2 minutes." },
      { property: "og:title", content: "Partner With CaterX" },
      { property: "og:description", content: "Steady bulk catering orders for local commercial caterers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Partners,
});

function Partners() {
  const { user, ready } = useSessionUser();
  const [f, setF] = useState({ kitchen: "", city: "", fssai: "", capacity: "", samplePrice: "", price: "", phone: "", businessName: "", address: "", category: "", validUntil: "", evidenceUrl: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [offersAllSetup, setOffersAllSetup] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{14}$/.test(f.fssai)) { toast.error("FSSAI license number must be 14 digits"); return; }
    if (!user?.email) { toast.error("Sign in before applying as a caterer"); return; }
    setBusy(true);
    const token = localStorage.getItem("caterx_session_token");
    const result = await createVendor({ data: {
        token,
        kitchen_name: f.kitchen.trim(), city: f.city.trim(), fssai: f.fssai,
        capacity: Number(f.capacity), sample_price_per_plate: Number(f.samplePrice),
        price_per_plate: Number(f.price),
        includes_all_setup: offersAllSetup,
        extra_rate: null,
        phone: f.phone.trim() || null,
        owner_email: user.email.toLowerCase(),
        fssai_business_name: f.businessName.trim() || undefined,
        fssai_address: f.address.trim() || undefined,
        fssai_category: f.category.trim() || undefined,
        fssai_valid_until: f.validUntil || undefined,
        fssai_evidence_url: f.evidenceUrl.trim() || undefined,
      } }).catch(() => null);
    setBusy(false);
    if (!result?.success) { toast.error("Could not submit. Please try again."); return; }
    setDone(true);
  };

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-4 py-14 lg:grid-cols-2">
      <div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8 overflow-hidden rounded-3xl shadow-elegant">
          <img src={kitchen} alt="Chefs cooking in a partner commercial kitchen" width={1200} height={912} className="aspect-[16/10] w-full object-cover" />
        </motion.div>
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">CaterX for caterers</p>
        <h1 className="mt-2 text-4xl font-bold leading-tight sm:text-5xl">Partner With Us to Grow Your Commercial Caterer</h1>
        <p className="mt-4 text-lg text-muted-foreground">We bring you pre-qualified bulk orders from offices and families. You cook — we handle sales, customer support and collections.</p>
        <div className="mt-8 grid gap-4">
          {[[TrendingUp, "Fill idle capacity", "Access bulk catering requests from offices and families."], [Wallet, "Set your plate rate", "Choose and update your own rate after approval."], [IndianRupee, "Clear event costs", "Your listed plate rate is used directly to calculate caterer cost."]].map(([I, t, d]) => {
            const Icon = I as typeof Wallet;
            return (
              <div key={t as string} className="flex gap-4 rounded-xl border bg-card p-4">
                <Icon className="h-6 w-6 shrink-0 text-primary" />
                <div><p className="font-semibold">{t as string}</p><p className="text-sm text-muted-foreground">{d as string}</p></div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="h-fit rounded-3xl bg-card p-6 shadow-elegant sm:p-8 lg:sticky lg:top-24">
        {!ready ? (
          <div className="py-10 text-center text-muted-foreground">Checking your account…</div>
        ) : !user ? (
          <div className="py-8 text-center">
            <h2 className="text-2xl font-semibold">Sign in to apply</h2>
            <p className="mt-2 text-sm text-muted-foreground">Your caterer application will be linked to your CaterX account, so you can manage your rate after approval.</p>
            <Button asChild size="lg" className="mt-6 bg-gradient-brand shadow-elegant hover:opacity-90"><Link to="/auth">Sign in or create an account</Link></Button>
          </div>
        ) : done ? (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="py-10 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
            <h2 className="mt-4 text-2xl font-semibold">Application received</h2>
            <p className="mt-2 text-muted-foreground">Our partnerships team will verify your FSSAI license and call you within 24 hours.</p>
          </motion.div>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <h2 className="text-2xl font-semibold">Caterer signup</h2>
            <p className="text-sm text-muted-foreground">Linked to {user.email}. You can manage your plate rate once approved.</p>
            <F label="Caterer name"><Input required maxLength={100} value={f.kitchen} onChange={set("kitchen")} /></F>
            <div className="grid gap-4 sm:grid-cols-2">
              <F label="City"><Input required maxLength={60} value={f.city} onChange={set("city")} /></F>
              <F label="Phone (optional)"><Input type="tel" value={f.phone} onChange={set("phone")} /></F>
            </div>
            <F label="FSSAI license number">
              <Input required inputMode="numeric" maxLength={14} placeholder="14-digit number" value={f.fssai} onChange={set("fssai")} />
              <a className="text-sm text-primary underline" href="https://foscos.fssai.gov.in/" target="_blank" rel="noreferrer">Verify the licence on the official FoSCoS source</a>
            </F>
            <div className="grid gap-4 sm:grid-cols-2">
              <F label="Daily cooking capacity (plates)"><Input required type="number" min={20} max={20000} value={f.capacity} onChange={set("capacity")} /></F>
              <F label="Sample price per plate (₹)"><Input required type="number" min={50} max={5000} value={f.samplePrice} onChange={set("samplePrice")} /></F>
            </div>
            <div className="grid gap-3 rounded-lg border p-4">
              <F label="Price per plate (₹)">
                <div className="grid items-center gap-4 sm:grid-cols-2">
                  <Input required type="number" min={50} max={5000} value={f.price} onChange={set("price")} />
                  <div className="flex items-center gap-2">
                    <Checkbox id="offers-all-setup" checked={offersAllSetup} onCheckedChange={(checked) => setOffersAllSetup(checked === true)} />
                    <Label htmlFor="offers-all-setup" className="cursor-pointer">Inclusive all setup</Label>
                  </div>
                </div>
              </F>
              <p className="text-xs text-muted-foreground">Tick &quot;Inclusive all setup&quot; when the price covers food + counters + service boy. If it is unticked, the price is for food only.</p>
            </div>
            <F label="Business name"><Input required maxLength={100} value={f.businessName} onChange={set("businessName")} /></F>
            <F label="Address"><Input required maxLength={200} value={f.address} onChange={set("address")} /></F>
            <F label="Category"><Input required maxLength={100} value={f.category} onChange={set("category")} /></F>
            <F label="Valid until"><Input required type="date" value={f.validUntil} onChange={set("validUntil")} /></F>
            <F label="Evidence URL"><Input required type="url" value={f.evidenceUrl} onChange={set("evidenceUrl")} /></F>
            <Button type="submit" size="lg" className="bg-gradient-brand shadow-elegant hover:opacity-90" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Apply as partner</Button>
          </form>
        )}
      </div>
    </main>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>;
}
