import { ObjectId, type Db } from "mongodb";
import { z } from "zod";
import { kitchenCost } from "./pricing";
import { newRfqInvitation, newRfqLead, newRfqQuote, type JsonValue } from "./rfq-models";
import { catererNotifications, customerNotifications } from "./rfq-notifications.server";
import { validPortfolioUrl } from "./portfolio";

export class RfqApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const jsonValue = (depth: number): z.ZodType<JsonValue> => depth === 0
  ? z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()])
  : z.union([
    z.string().max(2000), z.number().finite(), z.boolean(), z.null(),
    z.array(jsonValue(depth - 1)).max(100),
    z.record(jsonValue(depth - 1)),
  ]);
const jsonContainer = z.union([z.array(jsonValue(4)).max(100), z.record(jsonValue(4))]);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/);
const eventDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Invalid event date");

export const createRfqInput = z.object({
  event_date: eventDate,
  event_type: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(60),
  guest_count: integer.min(1).max(20000),
  cuisine_preferences: jsonContainer,
  budget_min: integer,
  budget_max: integer,
  notes: z.string().trim().max(2000).nullable().optional(),
}).strict().refine((input) => input.budget_min <= input.budget_max, { message: "Invalid budget range" });

export const quoteInput = z.object({
  caterer_id: objectId,
  price_per_plate: integer.min(1),
  total_amount: integer.optional(),
  menu_breakdown: jsonContainer,
  valid_until: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(2000).nullable().optional(),
}).strict();

export type CreateRfqInput = z.infer<typeof createRfqInput>;
export type QuoteInput = z.infer<typeof quoteInput>;
export type RfqUser = { id: string; email: string };

function escapedRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function createRfq(db: Db, user: RfqUser, input: CreateRfqInput) {
  return db.client.withSession((session) => session.withTransaction(async () => {
    const now = new Date();
    const event = new Date(`${input.event_date}T00:00:00.000Z`);
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (event < today) throw new RfqApiError(400, "Event date cannot be in the past");
    const rfq = newRfqLead({
      _id: new ObjectId(), customer_id: new ObjectId(user.id), event_date: event,
      event_type: input.event_type, city: input.city, guest_count: input.guest_count,
      cuisine_preferences: input.cuisine_preferences,
      budget_min: input.budget_min, budget_max: input.budget_max, notes: input.notes ?? null,
      expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000), quote_version: 0,
    });
    const matches = await db.collection("vendors").find({
      status: "approved", fssai_verification_status: "verified", deleted_at: null,
      capacity: { $gte: input.guest_count },
      city: { $regex: `^\\s*${escapedRegex(input.city)}\\s*$`, $options: "i" },
    }, { session }).toArray();
    const vendors = matches.filter((vendor) => validPortfolioUrl(vendor["portfolio_url"]));
    const invitations = vendors.map((vendor) => newRfqInvitation({
      _id: new ObjectId(), rfq_id: rfq._id, caterer_id: vendor._id, notified_at: null,
    }));
    const outbox = await catererNotifications(db, session, "RFQ_INVITED", rfq._id, vendors.map((vendor) => ({ vendor, quoteId: null })), now);
    await db.collection("rfq_leads").insertOne(rfq, { session });
    if (invitations.length) await db.collection("rfq_invitations").insertMany(invitations, { session });
    if (outbox.length) await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
    return { id: rfq._id.toHexString(), status: rfq.status, expires_at: rfq.expires_at.toISOString(), invited_count: invitations.length, notifications_queued: outbox.length };
  }));
}

export async function submitRfqQuote(db: Db, user: RfqUser, rfqId: ObjectId, input: QuoteInput) {
  const catererId = new ObjectId(input.caterer_id);
  return db.client.withSession((session) => session.withTransaction(async () => {
    const now = new Date();
    const validUntil = new Date(input.valid_until);
    if (validUntil <= now) throw new RfqApiError(400, "Quote validity must be in the future");
    const vendor = await db.collection("vendors").findOne({
      _id: catererId, owner_email: user.email.toLowerCase(), status: "approved",
      fssai_verification_status: "verified", deleted_at: null,
    }, { session });
    if (!vendor) throw new RfqApiError(403, "Caterer is not authorized");
    const lead = await db.collection("rfq_leads").findOneAndUpdate(
      { _id: rfqId, status: "OPEN", expires_at: { $gt: now } },
      { $inc: { quote_version: 1 } }, { session, returnDocument: "after" },
    );
    if (!lead) throw new RfqApiError(409, "RFQ is not open");
    const invitation = await db.collection("rfq_invitations").updateOne(
      { rfq_id: rfqId, caterer_id: catererId, status: "PENDING" },
      { $set: { status: "QUOTED" } }, { session },
    );
    if (!invitation.matchedCount) throw new RfqApiError(403, "No active invitation for this caterer");
    const total = kitchenCost(input.price_per_plate, lead["guest_count"]);
    if (!Number.isSafeInteger(total) || (input.total_amount !== undefined && input.total_amount !== total)) {
      throw new RfqApiError(400, "Quote total does not match price per plate and guest count");
    }
    const quote = newRfqQuote({
      _id: new ObjectId(), rfq_id: rfqId, caterer_id: catererId,
      price_per_plate: input.price_per_plate, total_amount: total,
      menu_breakdown: input.menu_breakdown,
      valid_until: validUntil, notes: input.notes ?? null,
    });
    const outbox = await customerNotifications(db, session, "QUOTE_SUBMITTED", rfqId, quote._id, catererId, lead["customer_id"], now);
    await db.collection("rfq_quotes").insertOne(quote, { session });
    await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
    return { id: quote._id.toHexString(), rfq_id: rfqId.toHexString(), status: quote.status, total_amount: total };
  }));
}

export function isObjectId(value: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(value);
}
