import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteEstimateRateCard, estimateRateCardSchema, saveEstimateRateCard } from "@/lib/mongo-data.functions";
import { DIETS, EVENT_TYPES, FORMATS, SETUPS, SETUP_LABEL, inr, type EstimateRateCard } from "@/lib/pricing";

const emptyForm = {
  eventType: EVENT_TYPES[0] as string, diet: DIETS[0] as string, format: FORMATS[0] as string, setup: SETUPS[0] as string,
  minGuests: "20", maxGuests: "", pricePerPlate: "", deliveryCharge: "0", taxIncluded: true, taxPercent: "0",
  menuDescription: "", validFrom: "", validUntil: "",
};

interface Props {
  vendorId: string;
  cards: EstimateRateCard[];
  approved: boolean;
  onSaved: () => Promise<unknown>;
}

export function EstimateRateCards({ vendorId, cards, approved, onSaved }: Props) {
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prefix = `estimate-${vendorId}`;
  const set = (key: keyof typeof emptyForm, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const reset = () => { setEditing(null); setForm(emptyForm); };

  const edit = (card: EstimateRateCard) => {
    setEditing(card.id);
    setForm({
      eventType: card.eventType, diet: card.diet, format: card.format, setup: card.setup,
      minGuests: String(card.minGuests), maxGuests: String(card.maxGuests), pricePerPlate: String(card.pricePerPlate),
      deliveryCharge: String(card.deliveryCharge), taxIncluded: card.taxIncluded, taxPercent: String(card.taxPercent),
      menuDescription: card.menuDescription, validFrom: card.validFrom, validUntil: card.validUntil,
    });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const result = estimateRateCardSchema.safeParse({
      ...form, minGuests: Number(form.minGuests), maxGuests: Number(form.maxGuests), pricePerPlate: Number(form.pricePerPlate),
      deliveryCharge: Number(form.deliveryCharge), taxPercent: Number(form.taxPercent),
    });
    if (!result.success) { toast.error(result.error.issues[0]?.message ?? "Invalid rate card"); return; }
    setBusy(true);
    try {
      await saveEstimateRateCard({ data: { token: localStorage.getItem("caterx_session_token"), vendorId, cardId: editing ?? undefined, card: result.data } });
      await onSaved();
      reset();
      toast.success("Estimate rate card saved");
    } catch (error) {
      console.error("Could not save estimate rate card", error);
      toast.error("Could not save the rate card. Check approval and the 20-card limit.");
    } finally { setBusy(false); }
  };

  const remove = async (cardId: string) => {
    setBusy(true);
    try {
      await deleteEstimateRateCard({ data: { token: localStorage.getItem("caterx_session_token"), vendorId, cardId } });
      await onSaved();
      if (editing === cardId) reset();
      toast.success("Estimate rate card removed");
    } catch (error) {
      console.error("Could not remove estimate rate card", error);
      toast.error("Could not remove the rate card");
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-5 border-t pt-4">
      <h4 className="font-semibold">Customer estimate rate cards</h4>
      <p className="mt-1 text-xs text-muted-foreground">
        These are customer-facing prices, separate from your legacy bid rate. The 10% booking commission is deducted from the customer price.
        Only approved, FSSAI-verified caterers count. Re-save a card at least every 30 days to keep it eligible.
      </p>
      {cards.map((card) => (
        <div key={card.id} className="mt-3 rounded border p-3 text-sm">
          <p className="font-medium">{card.eventType} · {card.diet} · {card.format} · {SETUP_LABEL[card.setup]}</p>
          <p>{inr(card.pricePerPlate)}/plate · {card.minGuests}–{card.maxGuests} guests · delivery {inr(card.deliveryCharge)}</p>
          <p className="text-muted-foreground">{card.validFrom} to {card.validUntil} · {card.taxIncluded ? "tax included" : `${card.taxPercent}% tax extra`}</p>
          <p className="text-muted-foreground">Last updated: {new Date(card.updatedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
          <p className="text-muted-foreground">{card.menuDescription}</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!approved || busy} onClick={() => edit(card)}>Edit / refresh</Button>
            <Button type="button" size="sm" variant="outline" disabled={!approved || busy} onClick={() => void remove(card.id)}>Remove</Button>
          </div>
        </div>
      ))}
      <form className="mt-4 grid gap-3" onSubmit={(event) => void save(event)}>
        <p className="text-sm font-semibold">{editing ? "Edit rate card" : "Add rate card"}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["eventType", "Event type", EVENT_TYPES],
            ["diet", "Diet", DIETS],
            ["format", "Meal format", FORMATS],
            ["setup", "Setup", SETUPS],
          ] as const).map(([key, label, options]) => (
            <div key={key} className="grid gap-1">
              <Label htmlFor={`${prefix}-${key}`}>{label}</Label>
              <select id={`${prefix}-${key}`} className="h-10 rounded-md border bg-background px-3 text-sm" disabled={!approved || busy} value={form[key]} onChange={(event) => set(key, event.target.value)}>
                {options.map((option) => <option key={option} value={option}>{key === "setup" ? SETUP_LABEL[option as keyof typeof SETUP_LABEL] : option}</option>)}
              </select>
            </div>
          ))}
          {([
            ["minGuests", "Minimum guests", "number", "20", "20000"],
            ["maxGuests", "Maximum guests", "number", "20", "20000"],
            ["pricePerPlate", "Customer price per plate (₹)", "number", "50", "50000"],
            ["deliveryCharge", "Delivery charge per event (₹)", "number", "0", "1000000"],
            ["validFrom", "Event date from", "date", undefined, undefined],
            ["validUntil", "Event date until", "date", undefined, undefined],
          ] as const).map(([key, label, type, min, max]) => (
            <div key={key} className="grid gap-1">
              <Label htmlFor={`${prefix}-${key}`}>{label}</Label>
              <Input id={`${prefix}-${key}`} required type={type} min={min} max={max} step={type === "number" ? 1 : undefined} disabled={!approved || busy} value={form[key]} onChange={(event) => set(key, event.target.value)} />
            </div>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.taxIncluded} disabled={!approved || busy} onChange={(event) => setForm((current) => ({ ...current, taxIncluded: event.target.checked, taxPercent: "0" }))} />
          Tax included in both plate and delivery prices
        </label>
        {!form.taxIncluded && (
          <div className="grid gap-1">
            <Label htmlFor={`${prefix}-tax`}>Tax percentage on plate and delivery subtotal</Label>
            <Input id={`${prefix}-tax`} required type="number" min={0} max={100} step="0.01" disabled={!approved || busy} value={form.taxPercent} onChange={(event) => set("taxPercent", event.target.value)} />
          </div>
        )}
        <div className="grid gap-1">
          <Label htmlFor={`${prefix}-menu`}>Included menu and services</Label>
          <Input id={`${prefix}-menu`} required minLength={5} maxLength={500} disabled={!approved || busy} value={form.menuDescription} onChange={(event) => set("menuDescription", event.target.value)} placeholder="Describe dishes and included services" />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={!approved || busy}>{editing ? "Save and refresh" : "Add rate card"}</Button>
          {editing && <Button type="button" variant="outline" onClick={reset}>Cancel</Button>}
        </div>
      </form>
      {!approved && <p className="mt-2 text-xs text-muted-foreground">Rate cards can be edited after approval.</p>}
    </div>
  );
}
