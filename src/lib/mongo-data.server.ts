import { ObjectId } from "mongodb";
import type { z } from "zod";
import { getMongoDb } from "./mongodb";
import { verifySessionToken } from "./auth.server";
import { estimate, listedRateFor, orderCommission, type BudgetCriteria, type EstimateRateCard, type Setup } from "./pricing";
import { estimateRateCardSchema } from "./mongo-data.functions";
import { validPortfolioUrl } from "./portfolio";
import { verifyPublicPortfolio } from "./portfolio.server";
import type { assignLeadSchema, bidDecisionSchema, commissionPaymentSchema, deleteRateCardSchema, deleteRecordSchema, kitchenPortfolioSchema, kitchenRateSchema, leadSchema, leadStatusSchema, rateCardRequestSchema, rfqSchema, reviewVendorSchema, bidSchema, sendBidSchema, tokenSchema, vendorSchema } from "./mongo-data.functions";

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

/** Public counts include the baseline plus approved vendors and accepted leads. */
export async function getPublicStats() {
  const db = await getMongoDb();
  const [approved, eventCount] = await Promise.all([
    db.collection("vendors").find({ status: "approved", deleted_at: null }).project({ city: 1 }).toArray(),
    db.collection("leads").countDocuments({ deleted_at: null, status: { $in: ["assigned", "deposit", "completed"] } }),
  ]);
  const cities = new Map<string, string>();
  for (const vendor of approved) {
    const city = String(vendor["city"] ?? "").replace(/\s+/g, " ").trim();
    if (city && !cities.has(city.toLowerCase())) cities.set(city.toLowerCase(), city);
  }
  return { kitchenCount: 10 + approved.length, eventCount: 25 + eventCount, cities: [...cities.values()].sort((a, b) => a.localeCompare(b)) };
}

export async function createLead(data: LeadInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const { token, ...lead } = data;
  const budget = await getBudgetEstimate({ city: data.city, eventDate: data.event_date, guests: data.guests, eventType: data.event_type, diet: data.diet, format: data.meal_format, setup: data.setup });
  const result = await db.collection("leads").insertOne({
    ...lead,
    price_min: budget.min,
    price_max: budget.max,
    price_estimate_source: budget.source,
    status: "new",
    assigned_vendor_id: null,
    invited_vendor_ids: [],
    vendor_bids: [],
    commission_percent: 10,
    commission_amount: null,
    kitchen_cost: null,
    settlement_status: "pending",
    user_id: user.id,
    created_at: new Date(),
  });
  return { success: true, id: result.insertedId.toHexString(), estimate: budget } as const;
}

export async function getBudgetEstimate(criteria: BudgetCriteria) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (criteria.eventDate < today) throw new Error("Event date cannot be in the past");
  const db = await getMongoDb();
  const city = criteria.city.trim().split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const vendors = await db.collection("vendors").find({
    city: { $regex: `^\\s*${city}\\s*$`, $options: "i" },
    capacity: { $gte: criteria.guests }, status: "approved", fssai_verification_status: "verified", deleted_at: null,
  }).project({ estimate_rate_cards: 1 }).toArray();
  const cards = vendors.map((vendor) => {
    if (!Array.isArray(vendor["estimate_rate_cards"])) return [];
    return vendor["estimate_rate_cards"].flatMap((card: unknown): EstimateRateCard[] => {
      if (!card || typeof card !== "object") return [];
      const record = card as Record<string, unknown>;
      const parsed = estimateRateCardSchema.safeParse(record);
      if (!parsed.success || typeof record["id"] !== "string" || !(record["updatedAt"] instanceof Date) || Number.isNaN(record["updatedAt"].getTime())) {
        console.warn("Ignoring invalid estimate rate card");
        return [];
      }
      return [{ ...parsed.data, id: record["id"], updatedAt: record["updatedAt"] }];
    });
  });
  return estimate(criteria, cards);
}

export async function saveEstimateRateCard(data: z.infer<typeof rateCardRequestSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const vendors = db.collection<{ owner_email: string; status: string; deleted_at?: Date | null; estimate_rate_cards?: EstimateRateCard[] }>("vendors");
  const filter = { _id: new ObjectId(data.vendorId), owner_email: user.email.toLowerCase(), status: "approved", deleted_at: null };
  const card = { ...data.card, id: data.cardId ?? new ObjectId().toHexString(), updatedAt: new Date() };
  const result = data.cardId
    ? await vendors.updateOne({ ...filter, "estimate_rate_cards.id": data.cardId }, { $set: { "estimate_rate_cards.$": card } })
    : await vendors.updateOne({ ...filter, $expr: { $lt: [{ $size: { $ifNull: ["$estimate_rate_cards", []] } }, 20] } }, { $push: { estimate_rate_cards: card } });
  if (!result.matchedCount) throw new Error("Caterer or rate card not found, or rate card limit reached");
  return { success: true } as const;
}

export async function deleteEstimateRateCard(data: z.infer<typeof deleteRateCardSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const result = await db.collection<{ owner_email: string; status: string; deleted_at?: Date | null; estimate_rate_cards?: EstimateRateCard[] }>("vendors").updateOne(
    { _id: new ObjectId(data.vendorId), owner_email: user.email.toLowerCase(), status: "approved", deleted_at: null, "estimate_rate_cards.id": data.cardId },
    { $pull: { estimate_rate_cards: { id: data.cardId } } },
  );
  if (!result.matchedCount) throw new Error("Caterer or rate card not found");
  return { success: true } as const;
}

export async function getMyLeads(data: TokenInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  return (await db.collection("leads").find({ user_id: user.id, deleted_at: null }).sort({ created_at: -1 }).toArray()).map(serialize);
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
  return (await db.collection("vendors").find({ owner_email: user.email.toLowerCase(), deleted_at: null }).sort({ created_at: -1 }).toArray()).map(serialize);
}

export async function getMyKitchenLeads(data: TokenInput) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const kitchens = await db.collection("vendors").find({ owner_email: user.email.toLowerCase(), status: "approved", fssai_verification_status: "verified", deleted_at: null }).project({ _id: 1 }).toArray();
  const ids = kitchens.map((item) => item["_id"]?.toHexString()).filter(Boolean);
  if (!ids.length) return [];
  const leads = await db.collection("leads").find({ deleted_at: null, $or: [{ invited_vendor_ids: { $in: ids } }, { assigned_vendor_id: { $in: ids } }] }).sort({ event_date: 1 }).toArray();
  return leads.flatMap((lead) => ids.filter((id) => {
    const assigned = lead["assigned_vendor_id"] === id;
    const invited = (lead["invited_vendor_ids"] as string[] | undefined)?.includes(id);
    const declined = (lead["vendor_bids"] as Array<{ vendor_id: string; response: string }> | undefined)?.some((bid) => bid.vendor_id === id && bid.response === "declined");
    return assigned || (invited && !declined && !CONFIRMED_STATUSES.includes(lead["status"]));
  }).map((id) => {
    const approval = lead["bid_approval"];
    const unlocked = lead["assigned_vendor_id"] === id && approval?.vendor_id === id && approval?.status === "approved"
      && lead["settlement_status"] === "paid" && CONFIRMED_STATUSES.includes(lead["status"])
      && lead["commission_percent"] === 10 && typeof approval?.bid_total === "number"
      && lead["kitchen_cost"] === approval.bid_total && lead["commission_amount"] === orderCommission(approval.bid_total)
      && Boolean(lead["commission_payment_reference"] && lead["commission_paid_at"] && lead["commission_verified_by"]);
    return {
      id: lead["_id"].toHexString(), kitchen_vendor_id: id, event_type: lead["event_type"], meal_format: lead["meal_format"],
      event_date: lead["event_date"], location: lead["location"], guests: lead["guests"], setup: lead["setup"],
      menu: lead["menu"], status: lead["status"], assigned_vendor_id: lead["assigned_vendor_id"],
      selected_bid_per_plate: lead["assigned_vendor_id"] === id ? lead["selected_bid_per_plate"] : null,
      bid_approval: lead["bid_approval"]?.vendor_id === id ? lead["bid_approval"] : null,
      contact_name: unlocked ? lead["contact_name"] : null, phone: unlocked ? lead["phone"] : null,
    };
  }));
}

export async function saveKitchenRate(data: z.infer<typeof kitchenRateSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const field = data.slot === "extra" ? "extra_rate.price_per_plate" : "price_per_plate";
  const filter: Record<string, unknown> = { _id: new ObjectId(data.id), owner_email: user.email.toLowerCase(), status: "approved", deleted_at: null };
  if (data.slot === "extra") filter["extra_rate"] = { $ne: null };
  const result = await db.collection("vendors").updateOne(filter, { $set: { [field]: data.rate } });
  if (!result.matchedCount) throw new Error("Forbidden");
  return { success: true } as const;
}

export async function saveKitchenPortfolio(data: z.infer<typeof kitchenPortfolioSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const filter = { _id: new ObjectId(data.id), owner_email: user.email.toLowerCase(), status: "approved", deleted_at: null };
  const vendors = db.collection("vendors");
  if (!await vendors.findOne(filter, { projection: { _id: 1 } })) throw new Error("Forbidden");
  if (!await verifyPublicPortfolio(data.url)) {
    return { success: false, error: "Could not access this Drive file or folder. Check the link and set General access to Anyone with the link." } as const;
  }
  const result = await vendors.updateOne(
    filter,
    { $set: { portfolio_url: data.url, portfolio_verified_at: new Date() } },
  );
  if (!result.matchedCount) throw new Error("Forbidden");
  return { success: true } as const;
}

export async function getAdminData(data: TokenInput) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const [leads, vendors] = await Promise.all([db.collection("leads").find({ deleted_at: null }).sort({ event_date: 1 }).toArray(), db.collection("vendors").find({ deleted_at: null }).sort({ created_at: -1 }).toArray()]);
  return { leads: leads.map(serialize), vendors: vendors.map(serialize) };
}

export async function deleteRecord(data: z.infer<typeof deleteRecordSchema>) {
  const admin = await requireAdmin(data.token);
  const db = await getMongoDb();
  const result = await db.collection(data.kind === "lead" ? "leads" : "vendors").updateOne(
    { _id: new ObjectId(data.id), deleted_at: null },
    { $set: { deleted_at: new Date(), deleted_by: admin.email } },
  );
  if (!result.matchedCount) throw new Error("Record not found");
  return { success: true } as const;
}

export async function recordCommissionPayment(data: z.infer<typeof commissionPaymentSchema>) {
  const admin = await requireAdmin(data.token);
  const db = await getMongoDb();
  const result = await db.collection("leads").updateOne({
    _id: new ObjectId(data.id), deleted_at: null, status: { $in: CONFIRMED_STATUSES },
    "bid_approval.status": "approved", settlement_status: "pending", commission_percent: 10,
    $expr: { $and: [
      { $eq: ["$assigned_vendor_id", "$bid_approval.vendor_id"] },
      { $eq: ["$kitchen_cost", "$bid_approval.bid_total"] },
      { $eq: ["$commission_amount", { $floor: { $add: [{ $divide: ["$bid_approval.bid_total", 10] }, 0.5] } }] },
    ] },
  }, { $set: { settlement_status: "paid", commission_payment_reference: data.reference, commission_paid_at: new Date(), commission_verified_by: admin.email } });
  if (!result.matchedCount) throw new Error("An approved booking with a pending commission is required");
  return { success: true } as const;
}

export async function updateLeadStatus(data: z.infer<typeof leadStatusSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const confirmed = CONFIRMED_STATUSES.includes(data.status);
  const filter = confirmed
    ? { _id: new ObjectId(data.id), deleted_at: null, status: { $in: CONFIRMED_STATUSES }, "bid_approval.status": "approved", $expr: { $eq: ["$assigned_vendor_id", "$bid_approval.vendor_id"] } }
    : { _id: new ObjectId(data.id), deleted_at: null, status: { $in: ["new", "broadcasted"] } };
  const result = await db.collection("leads").updateOne(filter, { $set: { status: data.status } });
  if (!result.matchedCount) throw new Error("Lead cannot be updated");
  return { success: true } as const;
}

const CONFIRMED_STATUSES = ["assigned", "deposit", "completed"];

async function findAcceptedBid(lead: any, vendorId: string) {
  const bid = (lead["vendor_bids"] as any[] | undefined)?.find((item) => item.vendor_id === vendorId && item.response === "accepted");
  if (!bid) throw new Error("The caterer must accept and submit a bid before assignment");
  return bid;
}

async function getListedRate(db: Awaited<ReturnType<typeof getMongoDb>>, vendorId: string, setup?: string) {
  const vendor = await db.collection("vendors").findOne({ _id: new ObjectId(vendorId), status: "approved", fssai_verification_status: "verified", deleted_at: null });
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
async function confirmAssignment(db: Awaited<ReturnType<typeof getMongoDb>>, leadId: ObjectId, vendorId: string, bid: any, sentAt: Date, extra: Record<string, unknown> = {}) {
  const kitchenCostAmount = Number(bid.bid_total ?? 0);
  const commissionPercent = 10;
  const commissionAmount = orderCommission(kitchenCostAmount, commissionPercent);
  const result = await db.collection("leads").updateOne({ _id: leadId, deleted_at: null, status: { $in: ["new", "broadcasted"] }, "bid_approval.status": "pending_customer", "bid_approval.vendor_id": vendorId, "bid_approval.sent_at": sentAt, "bid_approval.bid_per_plate": bid.bid_per_plate, "bid_approval.bid_total": bid.bid_total }, { $set: {
    assigned_vendor_id: vendorId,
    selected_bid_per_plate: bid.bid_per_plate,
    kitchen_cost: kitchenCostAmount,
    commission_percent: commissionPercent,
    commission_amount: commissionAmount,
    settlement_status: "pending",
    status: "assigned",
    ...extra,
  } });
  if (!result.matchedCount) throw new Error("The bid is no longer awaiting approval");
}

export async function assignLead(data: z.infer<typeof assignLeadSchema>) {
  await requireAdmin(data.token);
  throw new Error("Send the bid to the customer for approval before assignment");
}

/** Admin sends a bid above the kitchen's listed rate to the customer for approval. */
export async function sendBidToCustomer(data: z.infer<typeof sendBidSchema>) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.id), deleted_at: null });
  if (!lead) throw new Error("Lead not found");
  if (!lead["user_id"]) throw new Error("A customer account is required to approve this bid");
  if (CONFIRMED_STATUSES.includes(lead["status"])) throw new Error("This lead is already confirmed");
  const current = lead["bid_approval"];
  if (current?.status === "pending_customer") throw new Error("This bid is already waiting for customer approval");
  const bid = await findAcceptedBid(lead, data.vendorId);
  const listedRate = await getListedRate(db, data.vendorId, lead["setup"]);
  const vendor = await db.collection("vendors").findOne({ _id: new ObjectId(data.vendorId), status: "approved", fssai_verification_status: "verified", deleted_at: null });
  const portfolioUrl = validPortfolioUrl(vendor?.["portfolio_url"]);
  if (!portfolioUrl) throw new Error("The caterer must add a Google Drive portfolio link before this bid can be sent");
  const now = new Date();
  const result = await db.collection("leads").updateOne({ _id: new ObjectId(data.id), deleted_at: null, status: { $in: ["new", "broadcasted"] }, "bid_approval.status": { $ne: "pending_customer" }, vendor_bids: { $elemMatch: { vendor_id: data.vendorId, response: "accepted", bid_per_plate: bid.bid_per_plate, bid_total: bid.bid_total } } }, { $set: {
    bid_approval: {
      vendor_id: data.vendorId,
      kitchen_name: bid.kitchen_name,
      portfolio_url: portfolioUrl,
      bid_per_plate: bid.bid_per_plate,
      bid_total: bid.bid_total,
      listed_rate_per_plate: listedRate,
      status: "pending_customer",
      sent_at: now,
      decided_at: null,
    },
  } });
  if (!result.matchedCount) throw new Error("The bid has changed or another bid is awaiting approval");
  return { success: true } as const;
}

/** Customer approves or declines a bid that was sent for approval. Approval confirms the booking at the bid amount. */
export async function decideBidApproval(data: z.infer<typeof bidDecisionSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.id), user_id: user.id, deleted_at: null });
  if (!lead) throw new Error("Forbidden");
  const approval = lead["bid_approval"];
  if (approval?.status !== "pending_customer") throw new Error("No bid is waiting for your approval");
  const now = new Date();
  if (data.decision === "declined") {
    const result = await db.collection("leads").updateOne({ _id: lead["_id"], user_id: user.id, deleted_at: null, "bid_approval.status": "pending_customer", "bid_approval.vendor_id": approval.vendor_id, "bid_approval.sent_at": approval.sent_at }, { $set: { "bid_approval.status": "declined", "bid_approval.decided_at": now } });
    if (!result.matchedCount) throw new Error("The bid is no longer awaiting approval");
    return { success: true } as const;
  }
  const bid = await findAcceptedBid(lead, approval.vendor_id);
  if (bid.bid_per_plate !== approval.bid_per_plate || bid.bid_total !== approval.bid_total) throw new Error("The bid has changed");
  await getListedRate(db, approval.vendor_id, lead["setup"]);
  await confirmAssignment(db, lead["_id"], approval.vendor_id, bid, approval.sent_at, {
    "bid_approval.status": "approved",
    "bid_approval.decided_at": now,
  });
  return { success: true } as const;
}

export async function reviewVendor(data: z.infer<typeof reviewVendorSchema>) {
  const admin = await requireAdmin(data.token);
  const db = await getMongoDb();
  const current = await db.collection("vendors").findOne({ _id: new ObjectId(data.id), deleted_at: null });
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
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.leadId), deleted_at: null });
  if (!lead) throw new Error("Lead not found");
  if (CONFIRMED_STATUSES.includes(lead["status"])) throw new Error("This lead is already confirmed");
  const allSetup = lead["setup"] === "all_setup";
  const vendors = await db.collection("vendors").find({
    _id: { $in: data.vendorIds.map((id) => new ObjectId(id)) },
    status: "approved", deleted_at: null,
    fssai_verification_status: "verified",
    $or: allSetup
      ? [{ includes_all_setup: true }, { "extra_rate.includes_all_setup": true }]
      : [{ includes_all_setup: { $ne: true } }, { extra_rate: { $ne: null }, "extra_rate.includes_all_setup": { $ne: true } }],
  }).project({ _id: 1, portfolio_url: 1 }).toArray();
  const invitedVendorIds = vendors.filter((vendor) => validPortfolioUrl(vendor["portfolio_url"])).map((vendor) => vendor["_id"]!.toHexString());
  if (!invitedVendorIds.length) throw new Error("No verified approved caterers with a Google Drive portfolio were selected");
  const result = await db.collection("leads").updateOne({ _id: new ObjectId(data.leadId), deleted_at: null, status: { $in: ["new", "broadcasted"] } }, { $set: { status: "broadcasted" }, $addToSet: { invited_vendor_ids: { $each: invitedVendorIds } } });
  if (!result.matchedCount) throw new Error("This lead is no longer open");
  return { success: true, invitedVendorIds } as const;
}

export async function submitKitchenBid(data: z.infer<typeof bidSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  const vendor = await db.collection("vendors").findOne({ _id: new ObjectId(data.vendorId), owner_email: user.email.toLowerCase(), status: "approved", fssai_verification_status: "verified", deleted_at: null });
  if (!vendor) throw new Error("Forbidden or caterer not verified");
  const lead = await db.collection("leads").findOne({ _id: new ObjectId(data.leadId), deleted_at: null });
  if (!lead) throw new Error("Lead not found");
  const invited = (lead["invited_vendor_ids"] as string[] | undefined)?.includes(data.vendorId) ?? lead["assigned_vendor_id"] === data.vendorId;
  if (!invited) throw new Error("This caterer was not invited to bid");
  if (lead["status"] !== "broadcasted" || lead["bid_approval"]?.status === "pending_customer") throw new Error("This RFQ is no longer open for responses");
  if ((lead["vendor_bids"] as Array<{ vendor_id: string; response: string }> | undefined)?.some((bid) => bid.vendor_id === data.vendorId && bid.response === "declined")) throw new Error("This RFQ has been declined");
  if (data.response === "accepted" && data.bidPerPlate === undefined) throw new Error("Bid per plate is required");

  const bid = {
    vendor_id: data.vendorId,
    kitchen_name: vendor["kitchen_name"],
    response: data.response,
    bid_per_plate: data.response === "accepted" ? data.bidPerPlate : null,
    bid_total: data.response === "accepted" ? (data.bidPerPlate ?? 0) * lead["guests"] : null,
    note: data.note?.trim() || "",
    responded_at: new Date(),
  };
  const result = await db.collection("leads").updateOne({
    _id: new ObjectId(data.leadId), deleted_at: null, status: "broadcasted", invited_vendor_ids: data.vendorId,
    "bid_approval.status": { $ne: "pending_customer" },
    vendor_bids: { $not: { $elemMatch: { vendor_id: data.vendorId, response: "declined" } } },
  }, [{ $set: { vendor_bids: { $concatArrays: [
    { $filter: { input: { $ifNull: ["$vendor_bids", []] }, as: "bid", cond: { $ne: ["$$bid.vendor_id", data.vendorId] } } },
    [ { $literal: bid } ],
  ] } } }]);
  if (!result.matchedCount) throw new Error("This RFQ is no longer open for responses");
  return { success: true } as const;
}
