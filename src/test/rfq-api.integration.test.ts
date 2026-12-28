// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { SignJWT } from "jose";
import { migrateRfqCollections } from "@/lib/rfq-migration.server";
import { expireRfqs } from "@/lib/rfq-expiry.server";

const state = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => {
    if (!state.db) throw new Error("Missing test database");
    return state.db;
  },
}));

import { postRfq, postRfqQuote } from "@/lib/rfq-http.server";

const uri = process.env["RFQ_TEST_MONGODB_URI"];
describe.skipIf(!uri)("RFQ API with MongoDB transactions", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const databaseName = `caterx_rfq_api_test_${new ObjectId().toHexString()}`;
  const customerId = new ObjectId();
  const vendorId = new ObjectId();
  const ownerId = new ObjectId();
  const otherOwnerId = new ObjectId();
  let db: Db;
  let customerToken: string;
  let ownerToken: string;
  let otherToken: string;
  const originalSecret = process.env["SESSION_SECRET"];

  const payload = {
    event_date: "2099-12-30", event_type: "Lunch", city: "noida", guest_count: 100,
    cuisine_preferences: ["Indian"], budget_min: 100, budget_max: 500, notes: null,
  };
  const quote = {
    caterer_id: vendorId.toHexString(), price_per_plate: 120, total_amount: 12000,
    menu_breakdown: { mains: ["Rice"] }, valid_until: "2099-12-30T12:00:00Z",
  };
  const request = (body: unknown, token?: string) => new Request("http://localhost/api/rfqs", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const tokenFor = (id: ObjectId, email: string) => new SignJWT({ email, role: "user" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(id.toHexString()).setExpirationTime("1h")
    .sign(new TextEncoder().encode("rfq-integration-test-secret"));
  const create = async () => {
    const response = await postRfq(request(payload, customerToken));
    expect(response.status).toBe(201);
    return response.json() as Promise<{ id: string; invited_count: number; notifications_queued: number }>;
  };

  beforeAll(async () => {
    process.env["SESSION_SECRET"] = "rfq-integration-test-secret";
    await client.connect();
    db = client.db(databaseName);
    state.db = db;
    await migrateRfqCollections(db);
    await db.collection("users").insertMany([
      { _id: customerId, email: "customer@example.test", email_verified: true },
      { _id: ownerId, email: "owner@example.test", email_verified: true },
      { _id: otherOwnerId, email: "other@example.test", email_verified: true },
    ]);
    await db.collection("vendors").insertMany([
      { _id: vendorId, city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "verified", owner_email: "owner@example.test", phone: "9999999999", portfolio_url: "https://drive.google.com/drive/folders/123" },
      { city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "verified" },
      { city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "verified", portfolio_url: "https://evil.example" },
      { city: "Noida", capacity: 99, status: "approved", fssai_verification_status: "verified" },
      { city: "Delhi", capacity: 100, status: "approved", fssai_verification_status: "verified" },
      { city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "pending" },
      { city: "Noida", capacity: 100, status: "rejected", fssai_verification_status: "verified" },
      { city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "verified", deleted_at: new Date() },
    ]);
    [customerToken, ownerToken, otherToken] = await Promise.all([
      tokenFor(customerId, "customer@example.test"), tokenFor(ownerId, "owner@example.test"), tokenFor(otherOwnerId, "other@example.test"),
    ]);
  });

  afterAll(async () => {
    if (db) await db.dropDatabase();
    state.db = null;
    if (originalSecret === undefined) delete process.env["SESSION_SECRET"]; else process.env["SESSION_SECRET"] = originalSecret;
    await client.close();
  });

  it("authenticates, validates, matches eligible caterers, and queues available channels", async () => {
    expect((await postRfq(request(payload))).status).toBe(401);
    expect((await postRfq(request({ ...payload, budget_min: 600 }, customerToken))).status).toBe(400);
    const result = await create();
    expect(result).toMatchObject({ invited_count: 1, notifications_queued: 3 });
    const rfqId = new ObjectId(result.id);
    expect(await db.collection("rfq_invitations").countDocuments({ rfq_id: rfqId, caterer_id: vendorId, status: "PENDING" })).toBe(1);
    const queued = await db.collection("rfq_notification_outbox").find({ rfq_id: rfqId }).toArray();
    expect(queued.map((entry) => entry["channel"]).sort()).toEqual(["EMAIL", "IN_APP", "SMS"]);
    expect(queued.every((entry) => entry["status"] === "PENDING" && !("phone" in entry))).toBe(true);
    const rfq = await db.collection("rfq_leads").findOne({ _id: rfqId });
    expect(rfq?.["customer_id"]).toEqual(customerId);
    expect(rfq?.["expires_at"].getTime() - rfq?.["created_at"].getTime()).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000 - 1000);
  });

  it("rolls back invalid quotes, rejects other owners, and accepts only one concurrent quote", async () => {
    const result = await create();
    const rfqId = new ObjectId(result.id);
    expect((await postRfqQuote(request(quote, otherToken), result.id)).status).toBe(403);
    expect((await postRfqQuote(request({ ...quote, total_amount: 1 }, ownerToken), result.id)).status).toBe(400);
    expect((await db.collection("rfq_invitations").findOne({ rfq_id: rfqId }))?.["status"]).toBe("PENDING");
    expect((await db.collection("rfq_leads").findOne({ _id: rfqId }))?.["quote_version"]).toBe(0);
    const responses = await Promise.all([
      postRfqQuote(request(quote, ownerToken), result.id),
      postRfqQuote(request(quote, ownerToken), result.id),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 403]);
    expect(await db.collection("rfq_quotes").countDocuments({ rfq_id: rfqId, total_amount: 12000 })).toBe(1);
    expect(await db.collection("rfq_notification_outbox").countDocuments({ rfq_id: rfqId, event: "QUOTE_SUBMITTED" })).toBe(2);
    expect((await db.collection("rfq_invitations").findOne({ rfq_id: rfqId }))?.["status"]).toBe("QUOTED");
  });

  it("rejects expired RFQs before the worker runs and leaves selected RFQs untouched", async () => {
    const expired = await create();
    const selected = await create();
    const past = new Date(Date.now() - 1000);
    await db.collection("rfq_leads").updateOne({ _id: new ObjectId(expired.id) }, { $set: { expires_at: past } });
    await db.collection("rfq_leads").updateOne({ _id: new ObjectId(selected.id) }, { $set: { expires_at: past, status: "CATERER_SELECTED" } });
    expect((await postRfqQuote(request(quote, ownerToken), expired.id)).status).toBe(409);
    expect(await expireRfqs(db)).toBe(1);
    expect((await db.collection("rfq_leads").findOne({ _id: new ObjectId(expired.id) }))?.["status"]).toBe("EXPIRED");
    expect((await db.collection("rfq_leads").findOne({ _id: new ObjectId(selected.id) }))?.["status"]).toBe("CATERER_SELECTED");
    expect(await expireRfqs(db)).toBe(0);
  });
});
