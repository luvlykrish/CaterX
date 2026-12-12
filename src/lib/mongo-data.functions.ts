import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Handler bodies live in ./mongo-data.server and are loaded lazily so the database driver never reaches the client bundle.
export const tokenSchema = z.object({ token: z.string().nullable().optional() });
export const getPublicStats = createServerFn({ method: "GET" }).handler(async () => (await import("./mongo-data.server")).getPublicStats());
export const leadMenuSchema = z.object({
  headline: z.string().trim().min(1).max(200),
  mealFormat: z.string().trim().min(1).max(60),
  summary: z.string().max(1000),
  items: z.array(z.object({ course: z.string().max(60), name: z.string().min(1).max(160), description: z.string().max(500) })).min(1).max(12),
});
export type LeadMenu = z.infer<typeof leadMenuSchema>;
export const leadSchema = z.object({
  token: z.string().nullable().optional(), contact_name: z.string().min(1).max(80), business_name: z.string().max(100).nullable(), phone: z.string().min(10).max(20),
  event_date: z.string(), location: z.string().min(1).max(160), guests: z.number().int().min(20).max(5000),
  event_type: z.string(), diet: z.string(), meal_format: z.string(), setup: z.enum(["food", "all_setup"]).default("food"), price_min: z.number(), price_max: z.number(), whatsapp_optin: z.boolean(),
  menu: leadMenuSchema.nullable().optional(),
});
export const vendorSchema = z.object({
  token: z.string().nullable().optional(), kitchen_name: z.string().min(1).max(100), city: z.string().min(1).max(60),
  fssai: z.string().regex(/^\d{14}$/), capacity: z.number().int().min(20).max(20000),
  sample_price_per_plate: z.number().int().min(50).max(5000),
  price_per_plate: z.number().int().min(50).max(5000), includes_all_setup: z.boolean().default(false),
  extra_rate: z.object({ price_per_plate: z.number().int().min(50).max(5000), includes_all_setup: z.boolean() }).nullable().optional(),
  phone: z.string().nullable(), owner_email: z.string().email(),
  fssai_business_name: z.string().trim().min(2).max(160).optional(),
  fssai_address: z.string().trim().min(5).max(240).optional(),
  fssai_category: z.string().trim().min(2).max(100).optional(),
  fssai_valid_until: z.string().optional(),
  fssai_evidence_url: z.string().url().or(z.literal("")).optional(),
});

export const createLead = createServerFn({ method: "POST" }).validator((input) => leadSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).createLead(data));

export const getMyLeads = createServerFn({ method: "POST" }).validator((input) => tokenSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).getMyLeads(data));

export const createVendor = createServerFn({ method: "POST" }).validator((input) => vendorSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).createVendor(data));

export const getMyKitchens = createServerFn({ method: "POST" }).validator((input) => tokenSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).getMyKitchens(data));

export const getMyKitchenLeads = createServerFn({ method: "POST" }).validator((input) => tokenSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).getMyKitchenLeads(data));

export const kitchenRateSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), slot: z.enum(["primary", "extra"]).default("primary"), rate: z.number().int().min(50).max(5000) });
export const saveKitchenRate = createServerFn({ method: "POST" }).validator((input) => kitchenRateSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).saveKitchenRate(data));

export const getAdminData = createServerFn({ method: "POST" }).validator((input) => tokenSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).getAdminData(data));

export const deleteRecordSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), kind: z.enum(["lead", "vendor"]) });
export const deleteRecord = createServerFn({ method: "POST" }).validator((input) => deleteRecordSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).deleteRecord(data));
export const commissionPaymentSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), reference: z.string().trim().min(1).max(200) });
export const recordCommissionPayment = createServerFn({ method: "POST" }).validator((input) => commissionPaymentSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).recordCommissionPayment(data));

export const leadStatusSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), status: z.enum(["new", "broadcasted", "assigned", "deposit", "completed"]), assigned_vendor_id: z.string().nullable().optional() });
export const updateLeadStatus = createServerFn({ method: "POST" }).validator((input) => leadStatusSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).updateLeadStatus(data));

export const assignLeadSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), vendorId: z.string() });
export const assignLead = createServerFn({ method: "POST" }).validator((input) => assignLeadSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).assignLead(data));

export const sendBidSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), vendorId: z.string() });
export const sendBidToCustomer = createServerFn({ method: "POST" }).validator((input) => sendBidSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).sendBidToCustomer(data));

export const bidDecisionSchema = z.object({ token: z.string().nullable().optional(), id: z.string(), decision: z.enum(["approved", "declined"]) });
export const decideBidApproval = createServerFn({ method: "POST" }).validator((input) => bidDecisionSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).decideBidApproval(data));

export const reviewVendorSchema = z.object({
  token: z.string().nullable().optional(),
  id: z.string(),
  status: z.enum(["pending", "approved", "rejected"]),
  owner_email: z.string().email().nullable().optional(),
  fssai_verification_status: z.enum(["pending", "verified", "rejected"]).optional(),
  fssai_business_name: z.string().trim().max(160).optional(),
  fssai_address: z.string().trim().max(240).optional(),
  fssai_category: z.string().trim().max(100).optional(),
  fssai_valid_until: z.string().optional(),
  fssai_evidence_url: z.string().url().or(z.literal("")).optional(),
});
export const reviewVendor = createServerFn({ method: "POST" }).validator((input) => reviewVendorSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).reviewVendor(data));

export const rfqSchema = z.object({ token: z.string().nullable().optional(), leadId: z.string(), vendorIds: z.array(z.string()).min(1) });
export const sendLeadRfq = createServerFn({ method: "POST" }).validator((input) => rfqSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).sendLeadRfq(data));

export const bidSchema = z.object({ token: z.string().nullable().optional(), leadId: z.string(), vendorId: z.string(), response: z.enum(["accepted", "declined"]), bidPerPlate: z.number().int().min(50).max(5000).optional(), note: z.string().max(300).optional() });
export const submitKitchenBid = createServerFn({ method: "POST" }).validator((input) => bidSchema.parse(input)).handler(async ({ data }) => (await import("./mongo-data.server")).submitKitchenBid(data));

export interface SerializedLead {
  id: string;
  contact_name: string;
  business_name: string | null;
  phone: string;
  event_date: string;
  location: string;
  guests: number;
  event_type: string;
  diet: string;
  meal_format: string;
  setup?: "food" | "all_setup";
  menu?: LeadMenu | null;
  price_min: number;
  price_max: number;
  whatsapp_optin: boolean;
  status: "new" | "broadcasted" | "assigned" | "deposit" | "completed";
  assigned_vendor_id: string | null;
  user_id: string | null;
  created_at: string;
  invited_vendor_ids?: string[];
  vendor_bids?: Array<{ vendor_id: string; kitchen_name: string; response: "accepted" | "declined"; bid_per_plate: number | null; bid_total: number | null; note: string; responded_at: string | Date }>;
  bid_approval?: { vendor_id: string; kitchen_name: string; bid_per_plate: number; bid_total: number; listed_rate_per_plate: number; status: "pending_customer" | "approved" | "declined"; sent_at: string | Date; decided_at: string | Date | null } | null;
  selected_bid_per_plate?: number;
  kitchen_cost?: number;
  commission_percent?: number;
  commission_amount?: number;
  settlement_status?: "pending" | "paid" | "failed";
}

export interface SerializedVendor {
  id: string;
  kitchen_name: string;
  city: string;
  fssai: string;
  capacity: number;
  price_per_plate: number;
  includes_all_setup?: boolean;
  extra_rate?: { price_per_plate: number; includes_all_setup: boolean } | null;
  phone: string | null;
  owner_email: string | null;
  status: "pending" | "approved" | "rejected";
  fssai_verification_status?: "pending" | "verified" | "rejected";
  fssai_verified_at?: string | null;
  fssai_verified_by?: string | null;
  fssai_business_name?: string;
  fssai_address?: string;
  fssai_category?: string;
  fssai_valid_until?: string;
  fssai_evidence_url?: string;
}
