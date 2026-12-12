import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { migrateRfqCollections } from "@/lib/rfq-migration.server";
import { transitionRfqStatus } from "@/lib/rfq-state.server";
import { newBooking } from "@/lib/rfq-models";
import { RFQ_COLLECTION_VALIDATORS_V1, RFQ_COLLECTION_VALIDATORS_V2, RFQ_COLLECTION_VALIDATORS_V3, RFQ_COLLECTION_VALIDATORS_V4 } from "@/lib/rfq-schema";

const uri = process.env["RFQ_TEST_MONGODB_URI"];

describe.skipIf(!uri)("RFQ MongoDB migration", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const databaseName = `caterx_rfq_test_${new ObjectId().toHexString()}`;
  let db: Db;
  const id = new ObjectId();
  const now = new Date();
  const records = {
    rfq_leads: {
      customer_id: id, event_date: now, event_type: "Event", city: "Noida", guest_count: 100,
      cuisine_preferences: ["Indian"], budget_min: 100, budget_max: 200, notes: null,
      status: "OPEN", expires_at: now, created_at: now,
    },
    rfq_invitations: { rfq_id: id, caterer_id: id, notified_at: null, status: "PENDING" },
    rfq_quotes: {
      rfq_id: id, caterer_id: id, price_per_plate: 100, total_amount: 10000,
      menu_breakdown: { dishes: ["Rice"] }, valid_until: now, notes: null, status: "SUBMITTED", created_at: now,
    },
    sample_plate_requests: {
      rfq_id: id, quote_id: id, customer_id: id, caterer_id: id, tasting_date: now,
      delivery_or_dine_in: "delivery", tasting_fee: 100, payment_status: "UNPAID", status: "REQUESTED",
    },
    bookings: newBooking({
      _id: new ObjectId(), rfq_id: id, quote_id: id, customer_id: id, caterer_id: id,
      gross_amount: 10000, payment_gateway_order_id: null, transfer_id: null,
    }),
  };

  beforeAll(async () => {
    await client.connect();
    db = client.db(databaseName);
    await migrateRfqCollections(db);
  });

  afterAll(async () => {
    if (db) await db.dropDatabase();
    await client.close();
  });

  it("can safely rerun the migration", async () => {
    await expect(migrateRfqCollections(db)).resolves.toBeUndefined();
  });

  it("does not overwrite an existing collection with a different validator", async () => {
    const conflictDb = client.db(`${databaseName}_conflict`);
    try {
      await conflictDb.createCollection("rfq_leads");
      await expect(migrateRfqCollections(conflictDb)).rejects.toThrow("different validation");
      expect((await conflictDb.listCollections().toArray()).map((item) => item.name)).toEqual(["rfq_leads"]);
    } finally {
      await conflictDb.dropDatabase();
    }
  });

  it("upgrades the Step 1 lead validator without changing existing leads", async () => {
    const oldDb = client.db(`${databaseName}_upgrade`);
    try {
      await oldDb.createCollection("rfq_leads", {
        validator: RFQ_COLLECTION_VALIDATORS_V1.rfq_leads, validationLevel: "strict", validationAction: "error",
      });
      const { insertedId } = await oldDb.collection("rfq_leads").insertOne(records.rfq_leads);
      await migrateRfqCollections(oldDb);
      await transitionRfqStatus(oldDb, { collection: "rfq_leads", field: "status", id: insertedId, from: "OPEN", to: "QUOTING_CLOSED" });
      expect(await oldDb.collection("rfq_leads").findOne({ _id: insertedId })).toMatchObject({ status: "QUOTING_CLOSED", quote_version: 1 });
      await expect(migrateRfqCollections(oldDb)).resolves.toBeUndefined();
    } finally {
      await oldDb.dropDatabase();
    }
  });

  it("upgrades the Step 2 outbox without changing queued notifications", async () => {
    const oldDb = client.db(`${databaseName}_outbox_upgrade`);
    try {
      await oldDb.createCollection("rfq_notification_outbox", {
        validator: RFQ_COLLECTION_VALIDATORS_V2.rfq_notification_outbox, validationLevel: "strict", validationAction: "error",
      });

      const { insertedId } = await oldDb.collection("rfq_notification_outbox").insertOne({
        event: "RFQ_INVITED", channel: "IN_APP", status: "PENDING", rfq_id: id, quote_id: null,
        caterer_id: id, recipient_user_id: id, destination: null, created_at: now,
      });
      await migrateRfqCollections(oldDb);
      expect(await oldDb.collection("rfq_notification_outbox").findOne({ _id: insertedId })).toMatchObject({ event: "RFQ_INVITED", status: "PENDING" });
      await expect(oldDb.collection("rfq_notification_outbox").insertOne({
        event: "SAMPLE_COMPLETED_BOOKING_PROMPT", channel: "IN_APP", status: "PENDING", rfq_id: id, quote_id: id,
        caterer_id: id, recipient_user_id: id, destination: null, created_at: now, sample_request_id: id,
      })).resolves.toMatchObject({ acknowledged: true });
      await expect(migrateRfqCollections(oldDb)).resolves.toBeUndefined();
    } finally {
      await oldDb.dropDatabase();
    }
  });

  it("upgrades Step 3 booking and outbox validators while preserving existing records", async () => {
    const oldDb = client.db(`${databaseName}_checkout_upgrade`);
    try {
      for (const name of ["bookings", "rfq_notification_outbox"] as const) {
        await oldDb.createCollection(name, {
          validator: RFQ_COLLECTION_VALIDATORS_V3[name], validationLevel: "strict", validationAction: "error",
        });
      }
      const old = { ...records.bookings, _id: new ObjectId() };
      await oldDb.collection("bookings").insertOne(old);
      await migrateRfqCollections(oldDb);
      expect(await oldDb.collection("bookings").findOne({ _id: old._id })).toMatchObject(old);
      await expect(oldDb.collection("bookings").insertOne({
        ...old, _id: new ObjectId(), gross_amount: 105, platform_commission_amount: 10.5, caterer_net_amount: 94.5,
      })).resolves.toMatchObject({ acknowledged: true });
      await expect(migrateRfqCollections(oldDb)).resolves.toBeUndefined();
    } finally { await oldDb.dropDatabase(); }
  });

  it("upgrades the prior booking validator for manual payment without changing records", async () => {
    const oldDb = client.db(`${databaseName}_manual_upgrade`);
    try {
      await oldDb.createCollection("bookings", {
        validator: RFQ_COLLECTION_VALIDATORS_V4.bookings, validationLevel: "strict", validationAction: "error",
      });
      const old = { ...records.bookings, _id: new ObjectId() };
      await oldDb.collection("bookings").insertOne(old);
      await migrateRfqCollections(oldDb);
      expect(await oldDb.collection("bookings").findOne({ _id: old._id })).toMatchObject(old);
      await expect(oldDb.collection("bookings").insertOne({
        ...old, _id: new ObjectId(), payment_method: "MANUAL_COMMISSION",
      })).resolves.toMatchObject({ acknowledged: true });
      await expect(migrateRfqCollections(oldDb)).resolves.toBeUndefined();
    } finally { await oldDb.dropDatabase(); }
  });

  it("rejects invalid statuses in every status field", async () => {
    for (const [collection, record] of Object.entries(records)) {
      const fields = collection === "bookings" ? ["booking_status", "payment_status"]
        : collection === "sample_plate_requests" ? ["status", "payment_status"] : ["status"];
      for (const field of fields) {
        await expect(db.collection(collection).insertOne({ ...record, _id: new ObjectId(), [field]: "INVALID" })).rejects.toMatchObject({ code: 121 });
      }
      await expect(db.collection(collection).insertOne({ ...record, _id: new ObjectId() })).resolves.toMatchObject({ acknowledged: true });
    }
  });

  it("enforces the invitation uniqueness constraint", async () => {
    await expect(db.collection("rfq_invitations").insertOne(records.rfq_invitations)).rejects.toMatchObject({ code: 11000 });
  });

  it("enforces a single accepted quote and one active sample per quote", async () => {
    const rfqId = new ObjectId(), quoteId = new ObjectId();
    const accepted = { ...records.rfq_quotes, rfq_id: rfqId, status: "ACCEPTED" };
    await db.collection("rfq_quotes").insertOne(accepted);
    await expect(db.collection("rfq_quotes").insertOne({ ...accepted, _id: new ObjectId(), caterer_id: new ObjectId() })).rejects.toMatchObject({ code: 11000 });
    const sample = { ...records.sample_plate_requests, _id: new ObjectId(), quote_id: quoteId };
    await db.collection("sample_plate_requests").insertOne(sample);
    await expect(db.collection("sample_plate_requests").insertOne({ ...sample, _id: new ObjectId() })).rejects.toMatchObject({ code: 11000 });
    await db.collection("sample_plate_requests").updateOne({ _id: sample._id }, { $set: { status: "COMPLETED" } });
    await expect(db.collection("sample_plate_requests").insertOne({ ...sample, _id: new ObjectId() })).resolves.toMatchObject({ acknowledged: true });
  });

  it("rejects invalid or stale transitions without changing the document", async () => {
    const lead = await db.collection("rfq_leads").findOne({ customer_id: id });
    expect(lead).not.toBeNull();
    if (!lead) throw new Error("Missing test lead");
    const request = { collection: "rfq_leads", field: "status", id: lead._id, from: "OPEN", to: "QUOTING_CLOSED" } as const;
    await expect(transitionRfqStatus(db, { ...request, to: "BOOKED" })).rejects.toThrow("Invalid status transition");
    await expect(transitionRfqStatus(db, request)).resolves.toBeUndefined();
    await expect(transitionRfqStatus(db, request)).rejects.toThrow("status changed");
    expect((await db.collection("rfq_leads").findOne({ _id: lead._id }))?.["status"]).toBe("QUOTING_CLOSED");
  });
});
