import type { ObjectId } from "mongodb";
import type {
  LEAD_STATUSES, INVITATION_STATUSES, QUOTE_STATUSES, SAMPLE_PAYMENT_STATUSES,
  SAMPLE_STATUSES, BOOKING_PAYMENT_STATUSES, BOOKING_STATUSES,
} from "./rfq-schema";
import { bookingSplit } from "./pricing";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonContainer = JsonValue[] | { [key: string]: JsonValue };

export interface RfqLead {
  _id: ObjectId;
  customer_id: ObjectId;
  event_date: Date;
  event_type: string;
  city: string;
  guest_count: number;
  cuisine_preferences: JsonContainer;
  budget_min: number;
  budget_max: number;
  notes: string | null;
  status: (typeof LEAD_STATUSES)[number];
  expires_at: Date;
  created_at: Date;
  quote_version?: number;
}

export interface RfqInvitation {
  _id: ObjectId;
  rfq_id: ObjectId;
  caterer_id: ObjectId;
  notified_at: Date | null;
  status: (typeof INVITATION_STATUSES)[number];
}

export interface RfqQuote {
  _id: ObjectId;
  rfq_id: ObjectId;
  caterer_id: ObjectId;
  price_per_plate: number;
  total_amount: number;
  menu_breakdown: JsonContainer;
  valid_until: Date;
  notes: string | null;
  status: (typeof QUOTE_STATUSES)[number];
  created_at: Date;
}

export interface SamplePlateRequest {
  _id: ObjectId;
  rfq_id: ObjectId;
  quote_id: ObjectId;
  customer_id: ObjectId;
  caterer_id: ObjectId;
  tasting_date: Date;
  delivery_or_dine_in: string;
  tasting_fee: number;
  payment_status: (typeof SAMPLE_PAYMENT_STATUSES)[number];
  status: (typeof SAMPLE_STATUSES)[number];
}

export interface Booking {
  _id: ObjectId;
  rfq_id: ObjectId;
  quote_id: ObjectId;
  customer_id: ObjectId;
  caterer_id: ObjectId;
  gross_amount: number;
  commission_rate: number;
  platform_commission_amount: number;
  caterer_net_amount: number;
  payment_gateway_order_id: string | null;
  transfer_id: string | null;
  payment_status: (typeof BOOKING_PAYMENT_STATUSES)[number];
  booking_status: (typeof BOOKING_STATUSES)[number];
  payment_method?: "MANUAL_COMMISSION";
  created_at: Date;
}

export function newRfqLead(input: Omit<RfqLead, "status" | "created_at">): RfqLead {
  return { ...input, status: "OPEN", created_at: new Date() };
}

export function newRfqInvitation(input: Omit<RfqInvitation, "status">): RfqInvitation {
  return { ...input, status: "PENDING" };
}

export function newRfqQuote(input: Omit<RfqQuote, "status" | "created_at">): RfqQuote {
  return { ...input, status: "SUBMITTED", created_at: new Date() };
}

export function newSamplePlateRequest(input: Omit<SamplePlateRequest, "status" | "payment_status">): SamplePlateRequest {
  return { ...input, status: "REQUESTED", payment_status: "UNPAID" };
}

export function newBooking(input: Omit<Booking, "commission_rate" | "platform_commission_amount" | "caterer_net_amount" | "payment_status" | "booking_status" | "created_at">): Booking {
  const { commissionPaise, netPaise } = bookingSplit(input.gross_amount);
  return {
    ...input, commission_rate: 0.10, platform_commission_amount: commissionPaise / 100, caterer_net_amount: netPaise / 100,
    payment_status: "PENDING", booking_status: "CONFIRMED", created_at: new Date(),
  };
}
