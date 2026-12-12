import { ObjectId, type ClientSession, type Db, type Document } from "mongodb";

type Event = "RFQ_INVITED" | "QUOTE_SUBMITTED" | "QUOTE_ACCEPTED" | "QUOTE_REJECTED" | "SAMPLE_REQUESTED" | "SAMPLE_COMPLETED_BOOKING_PROMPT" | "BOOKING_CONFIRMED";
type OutboxItem = {
  _id: ObjectId;
  event: Event;
  channel: "EMAIL" | "SMS" | "IN_APP";
  status: "PENDING";
  rfq_id: ObjectId;
  quote_id: ObjectId | null;
  caterer_id: ObjectId;
  recipient_user_id: ObjectId | null;
  destination: string | null;
  created_at: Date;
  sample_request_id?: ObjectId;
};

function notification(
  event: Event, channel: OutboxItem["channel"], rfqId: ObjectId, catererId: ObjectId,
  quoteId: ObjectId | null, userId: ObjectId | null, destination: string | null, now: Date, sampleId?: ObjectId,
): OutboxItem {
  return {
    _id: new ObjectId(), event, channel, status: "PENDING", rfq_id: rfqId, quote_id: quoteId,
    caterer_id: catererId, recipient_user_id: userId, destination, created_at: now,
    ...(sampleId ? { sample_request_id: sampleId } : {}),
  };
}

export async function catererNotifications(
  db: Db, session: ClientSession, event: Event, rfqId: ObjectId,
  recipients: Array<{ vendor: Document & { _id: ObjectId }; quoteId: ObjectId | null }>, now: Date, sampleId?: ObjectId,
): Promise<OutboxItem[]> {
  const emails = recipients.map(({ vendor }) => typeof vendor["owner_email"] === "string" ? vendor["owner_email"].toLowerCase() : "").filter(Boolean);
  const owners = await db.collection("users").find({ email: { $in: emails }, email_verified: true }, { session }).project<{ _id: ObjectId; email: string }>({ email: 1 }).toArray();
  const ownersByEmail = new Map(owners.map((owner) => [owner.email.toLowerCase(), owner._id]));
  const outbox: OutboxItem[] = [];
  for (const { vendor, quoteId } of recipients) {
    const email = typeof vendor["owner_email"] === "string" ? vendor["owner_email"].toLowerCase() : "";
    const ownerId = ownersByEmail.get(email);
    if (ownerId) {
      outbox.push(notification(event, "EMAIL", rfqId, vendor._id, quoteId, ownerId, email, now, sampleId));
      outbox.push(notification(event, "IN_APP", rfqId, vendor._id, quoteId, ownerId, null, now, sampleId));
    }
    const phone = typeof vendor["phone"] === "string" ? vendor["phone"].trim() : "";
    if (/^\+?[0-9][0-9 -]{8,19}$/.test(phone)) {
      outbox.push(notification(event, "SMS", rfqId, vendor._id, quoteId, ownerId ?? null, phone, now, sampleId));
    }
  }
  return outbox;
}

export async function customerNotifications(
  db: Db, session: ClientSession, event: Event, rfqId: ObjectId, quoteId: ObjectId,
  catererId: ObjectId, customerId: ObjectId, now: Date, sampleId?: ObjectId,
): Promise<OutboxItem[]> {
  const customer = await db.collection("users").findOne({ _id: customerId }, { session });
  const outbox = [notification(event, "IN_APP", rfqId, catererId, quoteId, customerId, null, now, sampleId)];
  if (customer?.["email_verified"] === true && typeof customer["email"] === "string") {
    outbox.push(notification(event, "EMAIL", rfqId, catererId, quoteId, customerId, customer["email"], now, sampleId));
  }
  return outbox;
}
