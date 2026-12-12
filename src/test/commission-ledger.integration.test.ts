// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { SignJWT } from "jose";
import { migrateRfqCollections } from "@/lib/rfq-migration.server";
import { newBooking } from "@/lib/rfq-models";

const state = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => {
    if (!state.db) throw new Error("Missing test database");
    return state.db;
  },
}));
import { getCommissions, postSyncPayout } from "@/lib/rfq-http.server";

const uri = process.env["RFQ_TEST_MONGODB_URI"];
describe.skipIf(!uri)("commission ledger", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const database = `caterx_ledger_test_${new ObjectId().toHexString()}`;
  const admin = new ObjectId(),
    user = new ObjectId(),
    vendor = new ObjectId(),
    other = new ObjectId();
  const bookingId = new ObjectId(),
    rfqId = new ObjectId(),
    quoteId = new ObjectId();
  const original = {
    SESSION_SECRET: process.env["SESSION_SECRET"],
    RAZORPAY_KEY_ID: process.env["RAZORPAY_KEY_ID"],
    RAZORPAY_KEY_SECRET: process.env["RAZORPAY_KEY_SECRET"],
  };
  let db: Db, adminToken: string, userToken: string;
  const token = (id: ObjectId, email: string, role: string) =>
    new SignJWT({ email, role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id.toHexString())
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("ledger-test-secret"));
  const request = (method: string, tokenValue: string, query = "") =>
    new Request(`http://localhost/api/admin/commissions${query}`, {
      method,
      headers: { authorization: `Bearer ${tokenValue}` },
    });
  beforeAll(async () => {
    process.env["SESSION_SECRET"] = "ledger-test-secret";
    process.env["RAZORPAY_KEY_ID"] = "key";
    process.env["RAZORPAY_KEY_SECRET"] = "secret";
    await client.connect();
    db = client.db(database);
    state.db = db;
    await migrateRfqCollections(db);
    await db.collection("users").insertMany([
      { _id: admin, email: "admin@example.test", email_verified: true, role: "admin" },
      { _id: user, email: "user@example.test", email_verified: true, role: "user" },
    ]);
    await db.collection("vendors").insertMany([
      { _id: vendor, kitchen_name: "Test Kitchen" },
      { _id: other, kitchen_name: "Other" },
    ]);
    const make = (id: ObjectId, caterer: ObjectId, amount: number) =>
      newBooking({
        _id: id,
        rfq_id: new ObjectId(),
        quote_id: quoteId,
        customer_id: user,
        caterer_id: caterer,
        gross_amount: amount,
        payment_gateway_order_id: "order_test",
        transfer_id: "trf_test",
      });
    await db.collection("bookings").insertMany([
      {
        ...make(bookingId, vendor, 105),
        rfq_id: rfqId,
        payment_status: "PAID",
        created_at: new Date("2026-01-15T12:00:00Z"),
      },
      {
        ...make(new ObjectId(), vendor, 200),
        payment_status: "REFUNDED",
        created_at: new Date("2026-01-16T12:00:00Z"),
      },
      {
        ...make(new ObjectId(), other, 300),
        payment_status: "PAID",
        created_at: new Date("2026-02-01T00:00:00Z"),
      },
      { ...make(new ObjectId(), other, 500), payment_status: "PENDING" },
    ]);
    await db.collection("rfq_checkout_intents").insertOne({
      _id: rfqId,
      quote_id: quoteId,
      customer_id: user,
      caterer_id: vendor,
      booking_id: bookingId,
      account_id: "acc_vendor",
      gross_paise: 10500,
      commission_paise: 1050,
      net_paise: 9450,
      hold_until: new Date("2099-12-30T00:00:00Z"),
      receipt: "receipt",
      state: "READY",
      order_id: "order_test",
      transfer_id: "trf_test",
      payment_id: "pay_test",
      created_at: new Date(),
    });
    [adminToken, userToken] = await Promise.all([
      token(admin, "admin@example.test", "user"),
      token(user, "user@example.test", "admin"),
    ]);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    if (db) await db.dropDatabase();
    state.db = null;
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await client.close();
  });

  it("uses the stored admin role and returns net totals, filters, and paginated rows", async () => {
    expect((await getCommissions(request("GET", userToken))).status).toBe(403);
    const response = await getCommissions(
      request(
        "GET",
        adminToken,
        `?from=2026-01-01&to=2026-01-31&caterer_id=${vendor.toHexString()}&limit=1`,
      ),
    );
    expect(response.status).toBe(200);
    const page = await response.json();
    expect(page.totals).toMatchObject({
      gmv: 105,
      platform_revenue: 10.5,
      processed_refunds: 200,
      pending_payouts: 0,
      unknown_payouts: 94.5,
    });
    expect(page.bookings).toHaveLength(1);
    expect(page.next_cursor).toBeTruthy();
    const next = await getCommissions(
      request(
        "GET",
        adminToken,
        `?from=2026-01-01&to=2026-01-31&caterer_id=${vendor.toHexString()}&limit=1&cursor=${page.next_cursor}`,
      ),
    );
    expect((await next.json()).bookings).toHaveLength(1);
    expect((await getCommissions(request("GET", adminToken, "?from=2026-02-31"))).status).toBe(400);
  });

  it("records verified gateway snapshots without claiming an unverified payout", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        id: "trf_test",
        source: "order_test",
        recipient: "acc_vendor",
        amount: 9450,
        currency: "INR",
        amount_reversed: 0,
        status: "processed",
        settlement_status: "on_hold",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect((await postSyncPayout(request("POST", userToken), bookingId.toHexString())).status).toBe(
      403,
    );
    expect(
      (await postSyncPayout(request("POST", adminToken), bookingId.toHexString())).status,
    ).toBe(200);
    const ledger = await getCommissions(
      request("GET", adminToken, `?caterer_id=${vendor.toHexString()}&payout_status=ON_HOLD`),
    );
    const result = await ledger.json();
    expect(result.totals).toMatchObject({ gmv: 105, pending_payouts: 94.5, unknown_payouts: 0 });
    expect(result.bookings[0]).toMatchObject({
      payout_status: "ON_HOLD",
      caterer_name: "Test Kitchen",
    });
    expect(result.bookings[0].payout_checked_at).toBeTruthy();
    fetchMock.mockResolvedValueOnce(
      Response.json({
        id: "trf_test",
        source: "order_test",
        recipient: "acc_wrong",
        amount: 9450,
        currency: "INR",
        amount_reversed: 0,
        status: "processed",
        settlement_status: "settled",
      }),
    );
    expect(
      (await postSyncPayout(request("POST", adminToken), bookingId.toHexString())).status,
    ).toBe(502);
    expect(
      (await db.collection("rfq_payout_snapshots").findOne({ _id: bookingId }))?.["status"],
    ).toBe("ON_HOLD");
  });
});
