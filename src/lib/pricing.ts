export const EVENT_TYPES = ["Corporate Lunch", "House Party", "Wedding Buffet"] as const;
export const DIETS = ["Pure Veg", "Non-Veg Mix"] as const;
export const FORMATS = ["Thali Box", "Full Buffet"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type Diet = (typeof DIETS)[number];
export type Format = (typeof FORMATS)[number];

export const SETUPS = ["food", "all_setup"] as const;
export type Setup = (typeof SETUPS)[number];
export const SETUP_LABEL: Record<Setup, string> = {
  food: "Food only",
  all_setup: "Food + Counters and Service boy (All setup)",
};

export interface Quote {
  guests: number;
  eventType: EventType;
  diet: Diet;
  format: Format;
  setup: Setup;
}

export interface BudgetCriteria extends Quote {
  city: string;
  eventDate: string;
}

export interface EstimateRateCard {
  id: string;
  eventType: EventType;
  diet: Diet;
  format: Format;
  setup: Setup;
  minGuests: number;
  maxGuests: number;
  pricePerPlate: number;
  deliveryCharge: number;
  taxIncluded: boolean;
  taxPercent: number;
  menuDescription: string;
  validFrom: string;
  validUntil: string;
  updatedAt: Date;
}

export interface BudgetEstimate {
  min: number;
  max: number;
  totalMin: number;
  totalMax: number;
  source: "standard" | "lowest_rate" | "rate_range";
}

export const ESTIMATE_MIN_CATERERS = 10;
export const ESTIMATE_MAX_AGE_DAYS = 30;

const BASE: Record<EventType, number> = {
  "Corporate Lunch": 240,
  "House Party": 320,
  "Wedding Buffet": 480,
};

function standardEstimate(q: Quote): BudgetEstimate {
  let base = BASE[q.eventType];
  if (q.diet === "Non-Veg Mix") base += 70;
  if (q.format === "Full Buffet") base += 90;
  const discount = q.guests >= 350 ? 0.88 : q.guests >= 200 ? 0.93 : q.guests >= 100 ? 0.97 : 1;
  const min = Math.round(base * discount / 10) * 10 + (q.setup === "all_setup" ? 80 : 0);
  const max = Math.round(min * 1.28 / 10) * 10;
  return { min, max, totalMin: min * q.guests, totalMax: max * q.guests, source: "standard" };
}

export function estimateDisclosure(source: BudgetEstimate["source"]): string {
  if (source === "standard") return "General estimate based on standard assumptions, not caterer rates. Tax and delivery may be extra.";
  if (source === "lowest_rate") return "Lowest matching caterer rate, including stated tax and delivery. Final price and menu require confirmation.";
  return "Based on comparable caterer rates, including stated tax and delivery. Final price and menu require confirmation.";
}

/** Rate cards are customer prices; the booking commission is not added again. */
export function estimate(q: BudgetCriteria, catererCards: EstimateRateCard[][], now = new Date()): BudgetEstimate {
  const cutoff = now.getTime() - ESTIMATE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const totals = catererCards.flatMap((cards) => {
    const applicable = cards.filter((card) =>
      card.eventType === q.eventType && card.diet === q.diet && card.format === q.format && card.setup === q.setup
      && card.minGuests <= q.guests && card.maxGuests >= q.guests
      && card.validFrom <= q.eventDate && card.validUntil >= q.eventDate
      && card.updatedAt instanceof Date && card.updatedAt.getTime() >= cutoff && card.updatedAt.getTime() <= now.getTime(),
    ).map((card) => {
      const subtotalPaise = (card.pricePerPlate * q.guests + card.deliveryCharge) * 100;
      const taxBasisPoints = Math.round(card.taxPercent * 100);
      return subtotalPaise + (card.taxIncluded ? 0 : Math.round(subtotalPaise * taxBasisPoints / 10000));
    });
    return applicable.length ? [Math.min(...applicable)] : [];
  }).sort((a, b) => a - b);
  if (totals.length === 0) return standardEstimate(q);
  if (totals.length < ESTIMATE_MIN_CATERERS) {
    const total = totals[0]!;
    const perPlate = Math.round(total / q.guests) / 100;
    return { min: perPlate, max: perPlate, totalMin: total / 100, totalMax: total / 100, source: "lowest_rate" };
  }

  const percentile = (fraction: number) => {
    const position = (totals.length - 1) * fraction;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    return Math.round(totals[lower]! + (totals[upper]! - totals[lower]!) * (position - lower));
  };
  const minPaise = percentile(0.25);
  const maxPaise = percentile(0.75);
  return {
    min: Math.round(minPaise / q.guests) / 100,
    max: Math.round(maxPaise / q.guests) / 100,
    totalMin: minPaise / 100,
    totalMax: maxPaise / 100,
    source: "rate_range",
  };
}

/** Kitchen cost uses the kitchen's listed rate for every guest. */
export const kitchenCost = (pricePerPlate: number, guests: number) => pricePerPlate * guests;

export type VendorRate = { price_per_plate: number; includes_all_setup?: boolean | null };

/** A caterer has up to two plate prices, each either food-only or All setup; a price only applies to leads with that setup. */
export const listedRateFor = (vendor: VendorRate & { extra_rate?: VendorRate | null }, setup?: Setup | null) => {
  const wanted: Setup = setup ?? "food";
  for (const rate of [vendor, vendor.extra_rate]) {
    if (rate && (rate.includes_all_setup ? "all_setup" : "food") === wanted) return rate.price_per_plate;
  }
  return null;
};

/** A bid above the kitchen's listed plate rate must be approved by the customer before confirmation. */
export const bidNeedsCustomerApproval = (bidPerPlate: number, listedRatePerPlate: number) => bidPerPlate > listedRatePerPlate;

export const orderCommission = (kitchenCostAmount: number, commissionPercent = 10) =>
  Math.round(kitchenCostAmount * commissionPercent / 100);

export function bookingSplit(grossRupees: number) {
  const grossPaise = grossRupees * 100;
  if (!Number.isSafeInteger(grossRupees) || grossRupees < 0 || !Number.isSafeInteger(grossPaise)) {
    throw new Error("Invalid booking amount");
  }
  const commissionPaise = Math.round(grossPaise / 10);
  return { grossPaise, commissionPaise, netPaise: grossPaise - commissionPaise };
}

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
