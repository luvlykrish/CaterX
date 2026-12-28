// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { SignJWT } from "jose";
import { migrateRfqCollections } from "@/lib/rfq-migration.server";
import { newBooking, newRfqLead, newRfqQuote } from "@/lib/rfq-models";

const state = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => {
    if (!state.db) throw new Error("Missing test database");
    return state.db;
  },
}));
import { getRfqQuotes, patchSamplePlate, postSamplePlate, postSelectQuote } from "@/lib/rfq-http.server";

const uri = process.env["RFQ_TEST_MONGODB_URI"];
describe.skipIf(!uri)("RFQ customer decisions", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const databaseName = `caterx_rfq_decision_test_${new ObjectId().toHexString()}`;
  const customerId = new ObjectId(), ownerA = new ObjectId(), ownerB = new ObjectId(), vendorA = new ObjectId(), vendorB = new ObjectId();
  let db: Db;
  let customerToken: string, tokenA: string, tokenB: string;
  const originalSecret = process.env["SESSION_SECRET"];
  const tokenFor = (id: ObjectId, email: string) => new SignJWT({ email, role: "user" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(id.toHexString()).setExpirationTime("1h")
    .sign(new TextEncoder().encode("rfq-decision-test-secret"));
  const request = (method: string, token?: string, body?: unknown, query = "") => new Request(`http://localhost/api/test${query}`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const samplePayload = { tasting_date: "2099-12-01T10:00:00Z", delivery_or_dine_in: "delivery" };

  async function seed() {
    const rfq = newRfqLead({
      _id: new ObjectId(), customer_id: customerId, event_date: new Date("2099-12-30T00:00:00Z"),
      event_type: "Lunch", city: "Noida", guest_count: 100, cuisine_preferences: [],
      budget_min: 100, budget_max: 500, notes: null, expires_at: new Date(Date.now() + 86400000),
    });
    const makeQuote = (vendor: ObjectId) => newRfqQuote({
      _id: new ObjectId(), rfq_id: rfq._id, caterer_id: vendor, price_per_plate: 120,
      total_amount: 12000, menu_breakdown: { dishes: ["Rice"] }, notes: null,
      valid_until: new Date("2099-12-30T12:00:00Z"),
    });
    const a = makeQuote(vendorA), b = makeQuote(vendorB);
    await db.collection("rfq_leads").insertOne(rfq);
    await db.collection("rfq_quotes").insertMany([a, b]);
    return { rfq, a, b };
  }

  beforeAll(async () => {
    process.env["SESSION_SECRET"] = "rfq-decision-test-secret";
    await client.connect();
    db = client.db(databaseName);
    state.db = db;
    await migrateRfqCollections(db);
    await db.collection("users").insertMany([
      { _id: customerId, email: "customer@example.test", email_verified: true },
      { _id: ownerA, email: "a@example.test", email_verified: true },
      { _id: ownerB, email: "b@example.test", email_verified: true },
    ]);
    await db.collection("vendors").insertMany([
      { _id: vendorA, kitchen_name: "Kitchen A", city: "Noida", status: "approved", fssai_verification_status: "verified", owner_email: "a@example.test", phone: "9999999999", sample_price_per_plate: 250, portfolio_url: "https://drive.google.com/drive/folders/123" },
      { _id: vendorB, kitchen_name: "Kitchen B", city: "Noida", status: "approved", fssai_verification_status: "verified", owner_email: "b@example.test", phone: "8888888888", sample_price_per_plate: 300 },
    ]);
    [customerToken, tokenA, tokenB] = await Promise.all([
      tokenFor(customerId, "customer@example.test"), tokenFor(ownerA, "a@example.test"), tokenFor(ownerB, "b@example.test"),
    ]);
  });

  afterAll(async () => {
    if (db) await db.dropDatabase();
    state.db = null;
    if (originalSecret === undefined) delete process.env["SESSION_SECRET"]; else process.env["SESSION_SECRET"] = originalSecret;
    await client.close();
  });

  it("only lets the customer compare paginated quotes without exposing contact details", async () => {
    const { rfq } = await seed();
    await db.collection("leads").insertOne({ assigned_vendor_id: vendorA.toHexString(), status: "completed" });
    const booking = newBooking({ _id: new ObjectId(), rfq_id: rfq._id, quote_id: new ObjectId(), customer_id: customerId,
      caterer_id: vendorA, gross_amount: 1000, payment_gateway_order_id: null, transfer_id: null });
    await db.collection("bookings").insertOne({ ...booking, booking_status: "COMPLETED" });
    expect((await getRfqQuotes(request("GET", tokenA), rfq._id.toHexString())).status).toBe(404);
    expect((await getRfqQuotes(request("GET"), rfq._id.toHexString())).status).toBe(401);
    const first = await getRfqQuotes(request("GET", customerToken, undefined, "?limit=1"), rfq._id.toHexString());
    expect(first.status).toBe(200);
    const page = await first.json();
    expect(page.quotes).toHaveLength(1);
    expect(page.quotes[0].caterer).toMatchObject({ kitchen_name: "Kitchen A", rating: null, bio: null, past_events: 2, verified: true, portfolio_url: "https://drive.google.com/drive/folders/123" });
    expect(page.quotes[0].caterer).not.toHaveProperty("phone");
    expect(page.quotes[0].caterer).not.toHaveProperty("owner_email");
    expect(page.next_cursor).toBeTruthy();
    const next = await getRfqQuotes(request("GET", customerToken, undefined, `?limit=1&cursor=${page.next_cursor}`), rfq._id.toHexString());
    const secondPage = await next.json();
    expect(secondPage.quotes).toHaveLength(1);
    expect(secondPage.next_cursor).toBeNull();
  });

  it("atomically selects one quote and queues winner and loser notifications", async () => {
    const { rfq, a, b } = await seed();
    expect((await postSelectQuote(request("POST", tokenA), a._id.toHexString())).status).toBe(404);
    const responses = await Promise.all([
      postSelectQuote(request("POST", customerToken), a._id.toHexString()),
      postSelectQuote(request("POST", customerToken), b._id.toHexString()),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await db.collection("rfq_leads").findOne({ _id: rfq._id }))?.["status"]).toBe("CATERER_SELECTED");
    expect(await db.collection("rfq_quotes").countDocuments({ rfq_id: rfq._id, status: "ACCEPTED" })).toBe(1);
    expect(await db.collection("rfq_quotes").countDocuments({ rfq_id: rfq._id, status: "REJECTED" })).toBe(1);
    expect(await db.collection("rfq_notification_outbox").countDocuments({ rfq_id: rfq._id, event: "QUOTE_ACCEPTED" })).toBe(3);
    expect(await db.collection("rfq_notification_outbox").countDocuments({ rfq_id: rfq._id, event: "QUOTE_REJECTED" })).toBe(3);
  });

  it("blocks competing selections until a sample completes, without trusting the client for price or status", async () => {
    const { rfq, a, b } = await seed();
    expect((await postSamplePlate(request("POST", tokenA, samplePayload), b._id.toHexString())).status).toBe(404);
    expect((await postSamplePlate(request("POST", customerToken, { ...samplePayload, tasting_fee: 1 }), b._id.toHexString())).status).toBe(400);
    const samples = await Promise.all([
      postSamplePlate(request("POST", customerToken, samplePayload), b._id.toHexString()),
      postSamplePlate(request("POST", customerToken, samplePayload), b._id.toHexString()),
    ]);
    expect(samples.map((response) => response.status).sort()).toEqual([201, 409]);
    const created = await samples.find((response) => response.status === 201)?.json();
    expect(created).toMatchObject({ tasting_fee: 300, payment_status: "UNPAID", status: "REQUESTED" });
    expect((await postSelectQuote(request("POST", customerToken), a._id.toHexString())).status).toBe(409);
    expect((await patchSamplePlate(request("PATCH", tokenA, { status: "CONFIRMED" }), created.id)).status).toBe(403);
    expect((await patchSamplePlate(request("PATCH", tokenB, { status: "COMPLETED" }), created.id)).status).toBe(409);
    expect((await patchSamplePlate(request("PATCH", tokenB, { status: "CONFIRMED" }), created.id)).status).toBe(200);
    expect((await patchSamplePlate(request("PATCH", tokenB, { status: "COMPLETED" }), created.id)).status).toBe(200);
    expect((await patchSamplePlate(request("PATCH", tokenB, { status: "COMPLETED" }), created.id)).status).toBe(409);
    expect(await db.collection("rfq_notification_outbox").countDocuments({ rfq_id: rfq._id, event: "SAMPLE_COMPLETED_BOOKING_PROMPT", sample_request_id: new ObjectId(created.id) })).toBe(2);
    expect((await postSelectQuote(request("POST", customerToken), a._id.toHexString())).status).toBe(200);
    expect((await postSamplePlate(request("POST", customerToken, samplePayload), b._id.toHexString())).status).toBe(409);
    expect((await postSamplePlate(request("POST", customerToken, samplePayload), a._id.toHexString())).status).toBe(201);
  });

  it("serializes a competing sample request against selection", async () => {
    const { rfq, a, b } = await seed();
    const [selection, sample] = await Promise.all([
      postSelectQuote(request("POST", customerToken), a._id.toHexString()),
      postSamplePlate(request("POST", customerToken, samplePayload), b._id.toHexString()),
    ]);
    expect([[200, 409], [409, 201]]).toContainEqual([selection.status, sample.status]);
    const lead = await db.collection("rfq_leads").findOne({ _id: rfq._id });
    const active = await db.collection("sample_plate_requests").countDocuments({ rfq_id: rfq._id, quote_id: b._id, status: "REQUESTED" });
    expect(lead?.["status"] === "CATERER_SELECTED" && active > 0).toBe(false);
  });
});
