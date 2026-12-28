import { ObjectId, type Db } from "mongodb";
import { z } from "zod";
import { RfqApiError, type RfqUser } from "./rfq-api.server";
import { newSamplePlateRequest, type RfqLead, type RfqQuote, type SamplePlateRequest } from "./rfq-models";
import { catererNotifications, customerNotifications } from "./rfq-notifications.server";
import { validPortfolioUrl } from "./portfolio";

export const quotePageInput = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
}).strict();

export const sampleInput = z.object({
  tasting_date: z.string().datetime({ offset: true }),
  delivery_or_dine_in: z.enum(["delivery", "dine_in"]),
}).strict();

export const sampleStatusInput = z.object({ status: z.enum(["CONFIRMED", "COMPLETED"]) }).strict();
type SampleInput = z.infer<typeof sampleInput>;

export async function listRfqQuotes(db: Db, user: RfqUser, rfqId: ObjectId, page: z.infer<typeof quotePageInput>) {
  const lead = await db.collection<RfqLead>("rfq_leads").findOne({ _id: rfqId, customer_id: new ObjectId(user.id) }, { projection: { _id: 1 } });
  if (!lead) throw new RfqApiError(404, "RFQ not found");
  const filter = page.cursor ? { rfq_id: rfqId, _id: { $gt: new ObjectId(page.cursor) } } : { rfq_id: rfqId };
  const rows = await db.collection<RfqQuote>("rfq_quotes").find(filter).sort({ _id: 1 }).limit(page.limit + 1).toArray();
  const quotes = rows.slice(0, page.limit);
  const ids = quotes.map((quote) => quote.caterer_id);
  const [vendors, legacyCounts, bookingCounts] = await Promise.all([
    db.collection("vendors").find({ _id: { $in: ids }, deleted_at: null }).project<{
      _id: ObjectId; kitchen_name?: string; city?: string; bio?: string; rating?: number;
      status?: string; fssai_verification_status?: string; portfolio_url?: string;
    }>({ kitchen_name: 1, city: 1, bio: 1, rating: 1, status: 1, fssai_verification_status: 1, portfolio_url: 1 }).toArray(),
    db.collection("leads").aggregate<{ _id: string; count: number }>([
      { $match: { assigned_vendor_id: { $in: ids.map((id) => id.toHexString()) }, status: "completed", deleted_at: null } },
      { $group: { _id: "$assigned_vendor_id", count: { $sum: 1 } } },
    ]).toArray(),
    db.collection("bookings").aggregate<{ _id: ObjectId; count: number }>([
      { $match: { caterer_id: { $in: ids }, booking_status: "COMPLETED" } },
      { $group: { _id: "$caterer_id", count: { $sum: 1 } } },
    ]).toArray(),
  ]);
  const vendorMap = new Map(vendors.map((vendor) => [vendor._id.toHexString(), vendor]));
  const counts = new Map(legacyCounts.map((entry) => [entry._id, entry.count]));
  for (const entry of bookingCounts) {
    const key = entry._id.toHexString();
    counts.set(key, (counts.get(key) ?? 0) + entry.count);
  }
  return {
    quotes: quotes.map((quote) => {
      const vendor = vendorMap.get(quote.caterer_id.toHexString());
      const rating = vendor?.rating;
      return {
        id: quote._id.toHexString(), price_per_plate: quote.price_per_plate, total_amount: quote.total_amount,
        menu_breakdown: quote.menu_breakdown, valid_until: quote.valid_until.toISOString(),
        notes: quote.notes, status: quote.status, created_at: quote.created_at.toISOString(),
        caterer: {
          id: quote.caterer_id.toHexString(), kitchen_name: vendor?.kitchen_name ?? null, city: vendor?.city ?? null,
          rating: typeof rating === "number" && Number.isFinite(rating) && rating >= 0 && rating <= 5 ? rating : null,
          bio: typeof vendor?.bio === "string" ? vendor.bio : null,
          portfolio_url: validPortfolioUrl(vendor?.portfolio_url),
          past_events: counts.get(quote.caterer_id.toHexString()) ?? 0,
          verified: vendor?.status === "approved" && vendor.fssai_verification_status === "verified",
        },
      };
    }),
    next_cursor: rows.length > page.limit ? quotes.at(-1)?._id.toHexString() ?? null : null,
  };
}

export async function selectRfqQuote(db: Db, user: RfqUser, quoteId: ObjectId) {
  return db.client.withSession((session) => session.withTransaction(async () => {
    const now = new Date();
    const quotes = db.collection<RfqQuote>("rfq_quotes");
    const quote = await quotes.findOne({ _id: quoteId }, { session });
    if (!quote) throw new RfqApiError(404, "Quote not found");
    const leads = db.collection<RfqLead>("rfq_leads");
    const lead = await leads.findOne({ _id: quote.rfq_id, customer_id: new ObjectId(user.id) }, { session });
    if (!lead) throw new RfqApiError(404, "Quote not found");
    if ((lead.status !== "OPEN" && lead.status !== "QUOTING_CLOSED") || lead.expires_at <= now) throw new RfqApiError(409, "RFQ is not available for selection");
    if ((quote.status !== "SUBMITTED" && quote.status !== "SHORTLISTED") || quote.valid_until <= now) throw new RfqApiError(409, "Quote is not available for selection");
    if (await quotes.findOne({ rfq_id: lead._id, status: "ACCEPTED" }, { session, projection: { _id: 1 } })) throw new RfqApiError(409, "A quote has already been accepted");
    const winner = await db.collection("vendors").findOne({ _id: quote.caterer_id, status: "approved", fssai_verification_status: "verified", deleted_at: null }, { session });
    if (!winner) throw new RfqApiError(409, "Caterer is no longer available");
    const competingSample = await db.collection<SamplePlateRequest>("sample_plate_requests").findOne({
      rfq_id: quote.rfq_id, quote_id: { $ne: quoteId }, status: { $in: ["REQUESTED", "CONFIRMED"] },
    }, { session, projection: { _id: 1 } });
    if (competingSample) throw new RfqApiError(409, "Finish or cancel competing sample requests before selecting");
    if (lead.status === "OPEN") {
      const closed = await leads.updateOne(
        { _id: lead._id, customer_id: lead.customer_id, status: "OPEN", expires_at: { $gt: now } },
        { $set: { status: "QUOTING_CLOSED" }, $inc: { quote_version: 1 } }, { session },
      );
      if (!closed.matchedCount) throw new RfqApiError(409, "RFQ is no longer open");
    }
    const selected = await leads.updateOne(
      { _id: lead._id, customer_id: lead.customer_id, status: "QUOTING_CLOSED", expires_at: { $gt: now } },
      { $set: { status: "CATERER_SELECTED" }, $inc: { quote_version: 1 } }, { session },
    );
    if (!selected.matchedCount) throw new RfqApiError(409, "RFQ is no longer available for selection");
    const competitors = await quotes.find({ rfq_id: lead._id, _id: { $ne: quoteId }, status: { $in: ["SUBMITTED", "SHORTLISTED"] } }, { session }).toArray();
    const accepted = await quotes.updateOne(
      { _id: quoteId, status: { $in: ["SUBMITTED", "SHORTLISTED"] }, valid_until: { $gt: now } },
      { $set: { status: "ACCEPTED" } }, { session },
    );
    if (!accepted.matchedCount) throw new RfqApiError(409, "Quote is no longer available");
    await quotes.updateMany({ rfq_id: lead._id, _id: { $ne: quoteId }, status: { $in: ["SUBMITTED", "SHORTLISTED"] } }, { $set: { status: "REJECTED" } }, { session });
    const otherVendors = await db.collection("vendors").find({ _id: { $in: competitors.map((item) => item.caterer_id) } }, { session }).toArray();
    const vendorMap = new Map(otherVendors.map((vendor) => [vendor._id.toHexString(), vendor]));
    const losers = competitors.flatMap((item) => {
      const vendor = vendorMap.get(item.caterer_id.toHexString());
      return vendor ? [{ vendor, quoteId: item._id }] : [];
    });
    const outbox = [
      ...await catererNotifications(db, session, "QUOTE_ACCEPTED", lead._id, [{ vendor: winner, quoteId }], now),
      ...await catererNotifications(db, session, "QUOTE_REJECTED", lead._id, losers, now),
    ];
    if (outbox.length) await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
    return { id: quoteId.toHexString(), rfq_id: lead._id.toHexString(), status: "ACCEPTED", rfq_status: "CATERER_SELECTED" };
  }));
}

export async function requestSamplePlate(db: Db, user: RfqUser, quoteId: ObjectId, input: SampleInput) {
  return db.client.withSession((session) => session.withTransaction(async () => {
    const now = new Date();
    const tastingDate = new Date(input.tasting_date);
    if (tastingDate <= now) throw new RfqApiError(400, "Tasting date must be in the future");
    const quote = await db.collection<RfqQuote>("rfq_quotes").findOne({ _id: quoteId }, { session });
    if (!quote) throw new RfqApiError(404, "Quote not found");
    const leads = db.collection<RfqLead>("rfq_leads");
    const lead = await leads.findOne({ _id: quote.rfq_id, customer_id: new ObjectId(user.id) }, { session });
    if (!lead) throw new RfqApiError(404, "Quote not found");
    const selected = lead.status === "CATERER_SELECTED" && quote.status === "ACCEPTED";
    const stillOpen = (lead.status === "OPEN" || lead.status === "QUOTING_CLOSED") && lead.expires_at > now &&
      (quote.status === "SUBMITTED" || quote.status === "SHORTLISTED") && quote.valid_until > now;
    if (!selected && !stillOpen) throw new RfqApiError(409, "Quote is not available for a sample");
    const vendor = await db.collection("vendors").findOne({ _id: quote.caterer_id, status: "approved", fssai_verification_status: "verified", deleted_at: null }, { session });
    if (!vendor) throw new RfqApiError(409, "Caterer is no longer available");
    const fee = vendor["sample_price_per_plate"];
    if (!Number.isSafeInteger(fee) || fee < 0) throw new RfqApiError(409, "Caterer has no valid sample price");
    const locked = await leads.updateOne(
      { _id: lead._id, customer_id: lead.customer_id, status: lead.status, ...(selected ? {} : { expires_at: { $gt: now } }) },
      { $inc: { quote_version: 1 } }, { session },
    );
    if (!locked.matchedCount) throw new RfqApiError(409, "RFQ is no longer available");
    const active = await db.collection<SamplePlateRequest>("sample_plate_requests").findOne({ quote_id: quoteId, status: { $in: ["REQUESTED", "CONFIRMED"] } }, { session });
    if (active) throw new RfqApiError(409, "An active sample request already exists for this quote");
    const sample = newSamplePlateRequest({
      _id: new ObjectId(), rfq_id: lead._id, quote_id: quoteId, customer_id: lead.customer_id,
      caterer_id: quote.caterer_id, tasting_date: tastingDate, delivery_or_dine_in: input.delivery_or_dine_in, tasting_fee: fee,
    });
    const outbox = await catererNotifications(db, session, "SAMPLE_REQUESTED", lead._id, [{ vendor, quoteId }], now, sample._id);
    await db.collection<SamplePlateRequest>("sample_plate_requests").insertOne(sample, { session });
    if (outbox.length) await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
    return { id: sample._id.toHexString(), quote_id: quoteId.toHexString(), status: sample.status, tasting_fee: sample.tasting_fee, payment_status: sample.payment_status };
  }));
}

export async function updateSampleStatus(db: Db, user: RfqUser, sampleId: ObjectId, target: z.infer<typeof sampleStatusInput>["status"]) {
  return db.client.withSession((session) => session.withTransaction(async () => {
    const samples = db.collection<SamplePlateRequest>("sample_plate_requests");
    const sample = await samples.findOne({ _id: sampleId }, { session });
    if (!sample) throw new RfqApiError(404, "Sample request not found");
    const vendor = await db.collection("vendors").findOne({
      _id: sample.caterer_id, owner_email: user.email.toLowerCase(), status: "approved",
      fssai_verification_status: "verified", deleted_at: null,
    }, { session });
    if (!vendor) throw new RfqApiError(403, "Caterer is not authorized");
    const from = target === "CONFIRMED" ? "REQUESTED" : "CONFIRMED";
    const result = await samples.updateOne({ _id: sampleId, caterer_id: vendor._id, status: from }, { $set: { status: target } }, { session });
    if (!result.matchedCount) throw new RfqApiError(409, "Invalid sample status transition");
    if (target === "COMPLETED") {
      const outbox = await customerNotifications(db, session, "SAMPLE_COMPLETED_BOOKING_PROMPT",
        sample.rfq_id, sample.quote_id, sample.caterer_id, sample.customer_id, new Date(), sampleId);
      await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
    }
    return { id: sampleId.toHexString(), status: target };
  }));
}
