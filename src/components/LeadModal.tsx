import { useState } from "react";
import { CheckCircle2, Download, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { downloadProposal, type ProposalData } from "@/lib/pdf";
import { inr, SETUP_LABEL, type Quote } from "@/lib/pricing";
import { createLead, type LeadMenu } from "@/lib/mongo-data.functions";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  quote: Quote;
  est: { min: number; max: number; total: number };
  menu: LeadMenu | null;
  onRemoveMenu: () => void;
}

export function LeadModal({ open, onOpenChange, quote, est, menu, onRemoveMenu }: Props) {
  const [f, setF] = useState({ name: "", business: "", phone: "", date: "", location: "" });
  const [wa, setWa] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ProposalData | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\+?\d{10,13}$/.test(f.phone.replace(/\s/g, ""))) { toast.error("Enter a valid WhatsApp number"); return; }
    setBusy(true);
    const data = {
      contact_name: f.name.trim(),
      business_name: f.business.trim() || null,
      phone: f.phone.trim(),
      event_date: f.date,
      location: f.location.trim(),
      guests: quote.guests,
      event_type: quote.eventType,
      diet: quote.diet,
      meal_format: quote.format,
      setup: quote.setup,
      price_min: est.min,
      price_max: est.max,
      whatsapp_optin: wa,
      menu,
    };
    const token = localStorage.getItem("caterx_session_token");
    const result = await createLead({ data: { token, ...data } }).catch(() => null);
    setBusy(false);
    if (!result?.success) { toast.error("Could not submit. Please try again."); return; }
    const leadData: ProposalData = {
      contactName: f.name, businessName: f.business, phone: f.phone, eventDate: f.date, location: f.location,
      guests: quote.guests, eventType: quote.eventType, diet: quote.diet, format: quote.format, setup: SETUP_LABEL[quote.setup], menu, ...est,
    };
    setDone(leadData);
    toast.success("Proposal request received!");
    if (wa) {
      const num = f.phone.replace(/\D/g, "");
      const msg = `Hi ${f.name}, your CaterX quote: ${quote.guests} pax ${quote.diet} ${quote.format} (${quote.eventType}), ${SETUP_LABEL[quote.setup]}, on ${f.date}. Estimated ${inr(est.min)}–${inr(est.max)}/plate, total ~${inr(est.total)}.`;
      window.open(`https://wa.me/${num.length === 10 ? "91" + num : num}?text=${encodeURIComponent(msg)}`, "_blank");
    }
  };

  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) setTimeout(() => setDone(null), 200);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        {done ? (
          <div className="py-4 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-primary" />
            <h3 className="mt-4 text-2xl font-semibold">Your proposal is ready</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Our team will confirm a partner caterer after reviewing your event details.
            </p>
            <Button className="mt-6" onClick={() => downloadProposal(done)}>
              <Download className="h-4 w-4" /> Download PDF Proposal
            </Button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-2xl">Get your custom proposal</DialogTitle>
              <DialogDescription>
                {quote.guests} pax · {quote.diet} · {quote.format} · {SETUP_LABEL[quote.setup]} — {inr(est.min)}–{inr(est.max)}/plate
                {" "}Sign in before submitting to approve a caterer's bid in My Requests. Guest requests cannot be confirmed online.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="grid gap-4">
              <Field label="Contact name"><Input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Business name (optional)"><Input maxLength={100} value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="WhatsApp number"><Input required type="tel" placeholder="+91 98xxxxxxxx" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
                <Field label="Event date"><Input required type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
              </div>
              <Field label="Delivery location"><Input required maxLength={160} placeholder="Area, City" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
              {menu ? (
                <div className="flex items-start justify-between gap-3 rounded-lg border bg-secondary/50 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold">Requested menu: {menu.headline}</p>
                    <p className="mt-1 text-muted-foreground">{menu.items.length} dishes from the AI menu planner will be shared with caterers.</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={onRemoveMenu}>Remove</Button>
                </div>
              ) : null}
              <label className="flex items-center gap-3 rounded-lg border bg-secondary/50 p-3 text-sm">
                <Checkbox checked={wa} onCheckedChange={(v) => setWa(!!v)} />
                <MessageCircle className="h-4 w-4 text-primary" />
                Send quotation via WhatsApp immediately
              </label>
              <Button type="submit" size="lg" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Get Instant Custom Proposal
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div>;
}
