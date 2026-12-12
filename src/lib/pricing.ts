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

/** Extra per-plate amount for counters and a service boy when the All setup box is ticked. */
export const ALL_SETUP_ADDON_PER_PLATE = 80;

const BASE: Record<EventType, number> = {
  "Corporate Lunch": 240,
  "House Party": 320,
  "Wedding Buffet": 480,
};

export function estimate(q: Quote) {
  let base = BASE[q.eventType];
  if (q.diet === "Non-Veg Mix") base += 70;
  if (q.format === "Full Buffet") base += 90;
  const discount = q.guests >= 350 ? 0.88 : q.guests >= 200 ? 0.93 : q.guests >= 100 ? 0.97 : 1;
  const addon = q.setup === "all_setup" ? ALL_SETUP_ADDON_PER_PLATE : 0;
  const min = Math.round((base * discount) / 10) * 10 + addon;
  const max = Math.round((min * 1.28) / 10) * 10;
  const total = Math.round(((min + max) / 2) * q.guests);
  return { min, max, total };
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
