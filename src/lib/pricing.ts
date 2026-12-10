export const EVENT_TYPES = ["Corporate Lunch", "House Party", "Wedding Buffet"] as const;
export const DIETS = ["Pure Veg", "Non-Veg Mix"] as const;
export const FORMATS = ["Thali Box", "Full Buffet"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type Diet = (typeof DIETS)[number];
export type Format = (typeof FORMATS)[number];

export interface Quote {
  guests: number;
  eventType: EventType;
  diet: Diet;
  format: Format;
}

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
  const min = Math.round((base * discount) / 10) * 10;
  const max = Math.round((min * 1.28) / 10) * 10;
  const total = Math.round(((min + max) / 2) * q.guests);
  return { min, max, total };
}

/** Kitchen cost uses the kitchen's listed rate for every guest. */
export const kitchenCost = (pricePerPlate: number, guests: number) => pricePerPlate * guests;

/** A bid above the kitchen's listed plate rate must be approved by the customer before confirmation. */
export const bidNeedsCustomerApproval = (bidPerPlate: number, listedRatePerPlate: number) => bidPerPlate > listedRatePerPlate;

export const orderCommission = (kitchenCostAmount: number, commissionPercent = 10) =>
  Math.round(kitchenCostAmount * commissionPercent / 100);

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
