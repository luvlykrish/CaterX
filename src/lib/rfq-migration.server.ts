import type { Db } from "mongodb";
import { isDeepStrictEqual } from "node:util";
import { RFQ_COLLECTION_VALIDATORS, RFQ_COLLECTION_VALIDATORS_V1, RFQ_COLLECTION_VALIDATORS_V2, RFQ_COLLECTION_VALIDATORS_V3, RFQ_COLLECTION_VALIDATORS_V4 } from "./rfq-schema.ts";

export async function migrateRfqCollections(db: Db): Promise<void> {
  const existing = await db.listCollections({}, { nameOnly: false }).toArray();
  for (const [name, validator] of Object.entries(RFQ_COLLECTION_VALIDATORS)) {
    const collection = existing.find((item) => item.name === name);
    const compatible = isDeepStrictEqual(collection?.options?.["validator"], validator) ||
      (name === "rfq_leads" && isDeepStrictEqual(collection?.options?.["validator"], RFQ_COLLECTION_VALIDATORS_V1.rfq_leads)) ||
      (name === "bookings" && (isDeepStrictEqual(collection?.options?.["validator"], RFQ_COLLECTION_VALIDATORS_V3.bookings) ||
        isDeepStrictEqual(collection?.options?.["validator"], RFQ_COLLECTION_VALIDATORS_V4.bookings))) ||
      (name === "rfq_notification_outbox" && (
        isDeepStrictEqual(collection?.options?.["validator"], RFQ_COLLECTION_VALIDATORS_V2.rfq_notification_outbox) ||
        isDeepStrictEqual(collection?.options?.["validator"], RFQ_COLLECTION_VALIDATORS_V3.rfq_notification_outbox)));
    if (collection && (collection.type !== "collection" ||
      !compatible ||
      collection.options?.["validationLevel"] !== "strict" ||
      collection.options?.["validationAction"] !== "error")) {
      throw new Error(`Collection ${name} already exists with different validation; migration stopped`);
    }
  }
  for (const [name, validator] of Object.entries(RFQ_COLLECTION_VALIDATORS)) {
    if (!existing.some((item) => item.name === name)) {
      await db.createCollection(name, { validator, validationLevel: "strict", validationAction: "error" });
    } else if (!isDeepStrictEqual(existing.find((item) => item.name === name)?.options?.["validator"], validator)) {
      await db.command({ collMod: name, validator, validationLevel: "strict", validationAction: "error" });
    }
  }
  await db.collection("rfq_invitations").createIndex(
    { rfq_id: 1, caterer_id: 1 },
    { unique: true, name: "rfq_caterer_unique" },
  );
  await db.collection("rfq_leads").createIndex({ status: 1, expires_at: 1 }, { name: "rfq_expiry" });
  await db.collection("rfq_notification_outbox").createIndex({ status: 1, created_at: 1 }, { name: "notification_pending" });
  await db.collection("rfq_quotes").createIndex(
    { rfq_id: 1 }, { name: "one_accepted_quote_per_rfq", unique: true, partialFilterExpression: { status: "ACCEPTED" } },
  );
  await db.collection("sample_plate_requests").createIndex(
    { quote_id: 1 }, { name: "one_active_sample_per_quote", unique: true, partialFilterExpression: { status: { $in: ["REQUESTED", "CONFIRMED"] } } },
  );
  await db.collection("rfq_quotes").createIndex({ rfq_id: 1, _id: 1 }, { name: "quotes_by_rfq" });
  await db.collection("rfq_checkout_intents").createIndex(
    { order_id: 1 }, { name: "checkout_order_unique", unique: true, partialFilterExpression: { order_id: { $type: "string" } } },
  );
  await db.collection("rfq_manual_commissions").createIndex({ status: 1, _id: -1 }, { name: "manual_commissions_by_status" });
  await db.collection("rfq_manual_commissions").createIndex({ booking_id: 1 }, { name: "manual_booking_unique", unique: true });
}
