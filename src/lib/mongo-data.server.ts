import { ObjectId } from "mongodb";
import type { z } from "zod";
import { getMongoDb } from "./mongodb";
import { verifySessionToken } from "./auth.server";
import { bidNeedsCustomerApproval, listedRateFor, type Setup } from "./pricing";
import type { assignLeadSchema, bidDecisionSchema, kitchenRateSchema, leadSchema, leadStatusSchema, rfqSchema, reviewVendorSchema, bidSchema, sendBidSchema, tokenSchema, vendorSchema } from "./mongo-data.functions";

type TokenInput = z.infer<typeof tokenSchema>;
type LeadInput = z.infer<typeof leadSchema>;
type VendorInput = z.infer<typeof vendorSchema>;

function serialize(doc: any): Record<string, any> {
  const copy: Record<string, any> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (key === "_id" || key === "password_hash") continue;
    if (value instanceof ObjectId) copy[key] = value.toHexString();
    else if (value instanceof Date) copy[key] = value.toISOString();
    else copy[key] = value;
  }
  copy["id"] = doc["_id"]?.toHexString?.() ?? doc["id"];
  return copy;
}

async function requireAdmin(token: string | null | undefined) {
  const user = await verifySessionToken(token);
  if (!user || user.role !== "admin") throw new Error("Forbidden");
  return user;
}

/** Public counts and approved kitchen cities, derived live from approved vendor and accepted lead records. */
export async function getPublicStats() {
  const db = await getMongoDb();
  const [approved, eventCount] = await Promise.all([
    db.collection("vendors").find({ status: "approved" }).project({ city: 1 }).toArray(),
    db.collection("leads").countDocuments({ status: { $in: ["assigned", "deposit", "completed"] } }),
  ]);
  const cities = new Map<string, string>();
  for (const vendor of approved) {
    const city = String(vendor["city"] ?? "").replace(/\s+/g, " ").trim();
    if (city && !cities.has(city.toLowerCase())) cities.set(city.toLowerCase(), city);
  }
  return { kitchenCount: approved.length, eventCount, cities: [...cities.values()].sort((a, b) => a.localeCompare(b)) };
}

export async function createLead(data: LeadInput) {
  const user = await verifySessionToken(data.token);
  const db = await getMongoDb();
  const { token, ...lead } = data;
  const commissionPercent = Number(process.env["CATERX_COMMISSION_PERCENT"] || "10");
  const result = await db.collection("leads").insertOne({
    ...lead,
    status: "new",
    assigned_vendor_id: null,
    invited_vendor_ids: [],
    vendor_bids: [],
    commission_percent: commissionPercent,
    commission_amount: null,
    kitchen_cost: null,
    settlement_status: "pending",
    user_id: user?.id ?? null,
    created_at: new Date(),
  });
  return { success: true, id: result.insertedId.toHexString() } as const;
}

export async function getMyLeads(data: TokenInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  return (await db.collection("leads").find({ user_id: user.id }).sort({ created_at: -1 }).toArray()).map(serialize);
}

export async function createVendor(data: VendorInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  if (data.owner_email.toLowerCase() !== user.email.toLowerCase()) throw new Error("Forbidden");
  const db = await getMongoDb();
  const { token, ...vendor } = data;
  const result = await db.collection("vendors").insertOne({
    ...vendor,
    extra_rate: vendor.extra_rate ?? null,
    owner_email: data.owner_email.toLowerCase(),
    status: "pending",
    fssai_verification_status: "pending",
    fssai_verified_at: null,
    fssai_verified_by: null,
    created_at: new Date(),
  });
  return { success: true, id: result.insertedId.toHexString() } as const;
}

export async function getMyKitchens(data: TokenInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  return (await db.collection("vendors").find({ owner_email: user.email.toLowerCase() }).sort({ created_at: -1 }).toArray()).map(serialize);
}

export async function getMyKitchenLeads(data: TokenInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const kitchens = await db.collection("vendors").find({ owner_email: user.email.toLowerCase(), status: "approved" }).project({ _id: 1 }).toArray();
  const ids = kitchens.map((item) => item["_id"]?.toHexString()).filter(Boolean);
  if (!ids.length) return [];
  return (await db.collection("leads").find({ $or: [{ invited_vendor_ids: { $in: ids } }, { assigned_vendor_id: { $in: ids } }] }).sort({ event_date: 1 }).toArray()).map(serialize);
}

export async function saveKitchenRate(data: z.infer<typeof kitchenRateSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const field = data.slot === "extra" ? "extra_rate.price_per_plate" : "price_per_plate";
  const filter: Record<string, unknown> = { _id: new ObjectId(data.id), owner_email: user.email.toLowerCase(), status: "approved" };
  if (data.slot === "extra") filter["extra_rate"] = { $ne: null };
  const result = await db.collection("vendors").updateOne(filter, { $set: { [field]: data.rate } });
  if (!result.matchedCount) throw new Error("Forbidden");
  return { success: true } as const;
}

export async function getAdminData(data: TokenInput) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const [leads, vendors] = await Promise.all([db.collection("leads").find({}).sort({ event_date: 1 }).toArray(), db.collection("vendors").find({}).sort({ created_at: -1 }).toArray()]);
  return { leads: leads.map(serialize), vendors: vendors.map(serialize) };
}

export async function updateLeadStatus(data: z.infer<typeof leadStatusSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const patch: Record<string, unknown> = { status: data.status };
  if (data.status === "new" || data.status === "broadcasted") patch["assigned_vendor_id"] = null;
  else if (data["assigned_vendor_id"]) patch["assigned_vendor_id"] = data["assigned_vendor_id"];
  await db.collection("leads").updateOne({ _id: new ObjectId(data.id) }, { $set: patch });
  return { success: true } as const;
}

const CONFIRMED_STATUSES = ["assigned", "deposit", "completed"];

async function findAcceptedBid(lead: any, vendorId: string) {
  const bid = (lead["vendor_bids"] as any[] | undefined)?.find((item) => item.vendor_id === vendorId && item.response === "accepted");
  if (!bid) throw new Error("The caterer must accept and submit a bid before assignment");
  return bid;
}

async function getListedRate(db: Awaited<ReturnType<typeof getMongoDb>>, vendorId: string, setup?: string) {
  const vendor = await db.collection("vendors").findOne({ _id: new ObjectId(vendorId) });
  if (!vendor) throw new Error("Caterer not found");
  const extra = vendor["extra_rate"] as { price_per_plate: number; includes_all_setup: boolean } | null | undefined;
  const rate = listedRateFor({
    price_per_plate: Number(vendor["price_per_plate"]),
    includes_all_setup: vendor["includes_all_setup"] === true,
    extra_rate: extra ? { price_per_plate: Number(extra.price_per_plate), includes_all_setup: extra.includes_all_setup === true } : null,
  }, setup as Setup | undefined);
  if (rate == null) throw new Error("This caterer's price is for a different setup option");
  return rate;
}

/** Confirms a kitchen booking at the accepted bid amount. */
async function confirmAssignment(db: Awaited<ReturnType<typeof getMongoDb>>, leadId: ObjectId, vendorId: string, bid: any, extra: Record<string, unknown> = {}) {
  const kitchenCostAmount = Number(bid.bid_total ?? 0);
  const lead = await db.collection("leads").findOne({ _id: leadId });
  const commissionPercent = Number(lead?.["commission_percent"] ?? process.env["CATERX_COMMISSION_PERCENT"] ?? 10);
  const commissionAmount = Math.round(kitchenCostAmount * commissionPercent / 100);
  await db.collection("leads").updateOne({ _id: leadId }, { $set: {
    assigned_vendor_id: vendorId,
    selected_bid_per_plate: bid.bid_per_plate,
    kitchen_cost: kitchenCostAmount,
    commission_percent: commissionPercent,
    commission_amount: commissionAmount,
    settlement_status: "pending",
    status: "assigned",
    ...extra,
  } });
}

export async function assignLead(data: z.infer<typeof assignLeadSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.id) });
  if (!lead) throw new Error("Lead not found");
  if (CONFIRMED_STATUSES.includes(lead["status"])) throw new Error("This lead is already confirmed");
  const bid = await findAcceptedBid(lead, data.vendorId);
  const listedRate = await getListedRate(db, data.vendorId, lead["setup"]);
  if (bidNeedsCustomerApproval(Number(bid.bid_per_plate), listedRate)) throw new Error("This bid is above the caterer's listed rate. Send it to the customer for approval.");
  await confirmAssignment(db, new ObjectId(data.id), data.vendorId, bid);
  return { success: true } as const;
}

/** Admin sends a bid above the kitchen's listed rate to the customer for approval. */
export async function sendBidToCustomer(data: z.infer<typeof sendBidSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.id) });
  if (!lead) throw new Error("Lead not found");
  if (CONFIRMED_STATUSES.includes(lead["status"])) throw new Error("This lead is already confirmed");
  const current = lead["bid_approval"];
  if (current?.status === "pending_customer") throw new Error("This bid is already waiting for customer approval");
  const bid = await findAcceptedBid(lead, data.vendorId);
  const listedRate = await getListedRate(db, data.vendorId, lead["setup"]);
  if (!bidNeedsCustomerApproval(Number(bid.bid_per_plate), listedRate)) throw new Error("This bid is within the listed rate. Assign it directly.");
  const now = new Date();
  await db.collection("leads").updateOne({ _id: new ObjectId(data.id) }, { $set: {
    bid_approval: {
      vendor_id: data.vendorId,
      kitchen_name: bid.kitchen_name,
      bid_per_plate: bid.bid_per_plate,
      bid_total: bid.bid_total,
      listed_rate_per_plate: listedRate,
      status: "pending_customer",
      sent_at: now,
      decided_at: null,
    },
  } });
  return { success: true } as const;
}

/** Customer approves or declines a bid that was sent for approval. Approval confirms the booking at the bid amount. */
export async function decideBidApproval(data: z.infer<typeof bidDecisionSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.id), user_id: user.id });
  if (!lead) throw new Error("Forbidden");
  const approval = lead["bid_approval"];
  if (approval?.status !== "pending_customer") throw new Error("No bid is waiting for your approval");
  const now = new Date();
  if (data.decision === "declined") {
    await db.collection("leads").updateOne({ _id: lead["_id"] }, { $set: { "bid_approval.status": "declined", "bid_approval.decided_at": now } });
    return { success: true } as const;
  }
  const bid = await findAcceptedBid(lead, approval.vendor_id);
  await confirmAssignment(db, lead["_id"], approval.vendor_id, bid, {
    "bid_approval.status": "approved",
    "bid_approval.decided_at": now,
  });
  return { success: true } as const;
}

export async function reviewVendor(data: z.infer<typeof reviewVendorSchema>) {
  const admin = await requireAdmin(data.token);
  const db = await getMongoDb();
  const current = await db.collection("vendors").findOne({ _id: new ObjectId(data.id) });
  if (!current) throw new Error("Vendor not found");

  const patch: Record<string, unknown> = { status: data.status };
  if (data.owner_email !== undefined) patch["owner_email"] = data.owner_email?.toLowerCase() ?? null;

  if (data.fssai_verification_status !== undefined) {
    patch["fssai_verification_status"] = data.fssai_verification_status;
    if (data.fssai_verification_status === "verified") {
      patch["fssai_verified_at"] = new Date();
      patch["fssai_verified_by"] = admin.email;
    } else {
      patch["fssai_verified_at"] = null;
      patch["fssai_verified_by"] = null;
    }
  }
  if (data.fssai_business_name !== undefined) patch["fssai_business_name"] = data.fssai_business_name;
  if (data.fssai_address !== undefined) patch["fssai_address"] = data.fssai_address;
  if (data.fssai_category !== undefined) patch["fssai_category"] = data.fssai_category;
  if (data.fssai_valid_until !== undefined) patch["fssai_valid_until"] = data.fssai_valid_until;
  if (data.fssai_evidence_url !== undefined) patch["fssai_evidence_url"] = data.fssai_evidence_url;

  const finalVerification = data.fssai_verification_status ?? current["fssai_verification_status"];
  if (data.status === "approved" && finalVerification !== "verified") {
    throw new Error("FSSAI verification is required before approval");
  }

  await db.collection("vendors").updateOne({ _id: new ObjectId(data.id) }, { $set: patch });
  return { success: true } as const;
}

export async function sendLeadRfq(data: z.infer<typeof rfqSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.leadId) });
  if (!lead) throw new Error("Lead not found");
  const allSetup = lead["setup"] === "all_setup";
  const vendors = await db.collection("vendors").find({
    _id: { $in: data.vendorIds.map((id) => new ObjectId(id)) },
    status: "approved",
    fssai_verification_status: "verified",
    $or: allSetup
      ? [{ includes_all_setup: true }, { "extra_rate.includes_all_setup": true }]
      : [{ includes_all_setup: { $ne: true } }, { extra_rate: { $ne: null }, "extra_rate.includes_all_setup": { $ne: true } }],
  }).project({ _id: 1 }).toArray();
  if (!vendors.length) throw new Error("No verified approved caterers selected");
  const invitedVendorIds = vendors.map((vendor) => vendor["_id"]!.toHexString());
  await db.collection("leads").updateOne({ _id: new ObjectId(data.leadId) }, { $set: { status: "broadcasted", invited_vendor_ids: invitedVendorIds, assigned_vendor_id: null } });
  return { success: true, invitedVendorIds } as const;
}

export async function submitKitchenBid(data: z.infer<typeof bidSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const vendor = await db.collection("vendors").findOne({ _id: new ObjectId(data.vendorId), owner_email: user.email.toLowerCase(), status: "approved", fssai_verification_status: "verified" });
  if (!vendor) throw new Error("Forbidden or caterer not verified");
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.leadId) });
  if (!lead) throw new Error("Lead not found");
  const invited = (lead["invited_vendor_ids"] as string[] | undefined)?.includes(data.vendorId) ?? lead["assigned_vendor_id"] === data.vendorId;
  if (!invited) throw new Error("This caterer was not invited to bid");
  if (data.response === "accepted" && data.bidPerPlate === undefined) throw new Error("Bid per plate is required");

  const bids = Array.isArray(lead["vendor_bids"]) ? lead["vendor_bids"] as any[] : [];
  const existingIndex = bids.findIndex((bid: any) => bid.vendor_id === data.vendorId);
  const bid = {
    vendor_id: data.vendorId,
    kitchen_name: vendor["kitchen_name"],
    response: data.response,
    bid_per_plate: data.response === "accepted" ? data.bidPerPlate : null,
    bid_total: data.response === "accepted" ? (data.bidPerPlate ?? 0) * lead["guests"] : null,
    note: data.note?.trim() || "",
    responded_at: new Date(),
  };
  if (existingIndex >= 0) bids[existingIndex] = bid; else bids.push(bid);
  await db.collection("leads").updateOne({ _id: new ObjectId(data.leadId) }, { $set: { vendor_bids: bids } });
  return { success: true } as const;
}
