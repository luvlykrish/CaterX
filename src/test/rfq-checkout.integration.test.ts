// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { SignJWT } from "jose";
import { migrateRfqCollections } from "@/lib/rfq-migration.server";
import { newRfqLead, newRfqQuote } from "@/lib/rfq-models";

const state = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => {
    if (!state.db) throw new Error("Missing test database");
    return state.db;
  },
}));
import {
  getManualCommissions,
  getPaymentSettings,
  patchLinkedAccount,
  patchPaymentSettings,
  postCheckout,
  postManualCommission,
  postPaymentWebhook,
} from "@/lib/rfq-http.server";

const uri = process.env["RFQ_TEST_MONGODB_URI"];
describe.skipIf(!uri)("RFQ checkout", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const customer = new ObjectId(),
    owner = new ObjectId(),
    admin = new ObjectId(),
    vendor = new ObjectId();
  const databaseName = `caterx_checkout_test_${new ObjectId().toHexString()}`;
  let db: Db, customerToken: string, ownerToken: string, adminToken: string;
  const original = {
    SESSION_SECRET: process.env["SESSION_SECRET"],
    RAZORPAY_KEY_ID: process.env["RAZORPAY_KEY_ID"],
    RAZORPAY_KEY_SECRET: process.env["RAZORPAY_KEY_SECRET"],
    RAZORPAY_WEBHOOK_SECRET: process.env["RAZORPAY_WEBHOOK_SECRET"],
  };
  const token = (id: ObjectId, email: string, role = "user") =>
    new SignJWT({ email, role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id.toHexString())
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("checkout-session-secret"));
  const request = (method: string, tokenValue: string, body: unknown) =>
    new Request("http://localhost/api/test", {
      method,
      headers: { authorization: `Bearer ${tokenValue}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const webhook = (payload: unknown, signature?: string) => {
    const raw = JSON.stringify(payload);
    const signed = signature ?? createHmac("sha256", "webhook-secret").update(raw).digest("hex");
    return new Request("http://localhost/api/webhooks/payment", {
      method: "POST",
      headers: { "x-razorpay-signature": signed },
      body: raw,
    });
  };
  async function seed(eventDate = "2099-12-30T00:00:00Z") {
    const lead = newRfqLead({
      _id: new ObjectId(),
      customer_id: customer,
      event_date: new Date(eventDate),
      event_type: "Lunch",
      city: "Noida",
      guest_count: 1,
      cuisine_preferences: [],
      budget_min: 0,
      budget_max: 500,
      notes: null,
      expires_at: new Date(Date.now() + 86400000),
    });
    const quote = newRfqQuote({
      _id: new ObjectId(),
      rfq_id: lead._id,
      caterer_id: vendor,
      price_per_plate: 105,
      total_amount: 105,
      menu_breakdown: [],
      valid_until: new Date("2099-12-31T00:00:00Z"),
      notes: null,
    });
    await db.collection("rfq_leads").insertOne({ ...lead, status: "CATERER_SELECTED" });
    await db.collection("rfq_quotes").insertOne({ ...quote, status: "ACCEPTED" });
    return { lead, quote };
  }
  beforeAll(async () => {
    process.env["SESSION_SECRET"] = "checkout-session-secret";
    process.env["RAZORPAY_KEY_ID"] = "test-key";
    process.env["RAZORPAY_KEY_SECRET"] = "test-secret";
    process.env["RAZORPAY_WEBHOOK_SECRET"] = "webhook-secret";
    await client.connect();
    db = client.db(databaseName);
    state.db = db;
    await migrateRfqCollections(db);
    await db.collection("users").insertMany([
      { _id: customer, email: "customer@example.test", email_verified: true },
      { _id: owner, email: "owner@example.test", email_verified: true, role: "user" },
      { _id: admin, email: "admin@example.test", email_verified: true, role: "admin" },
    ]);
    await db.collection("vendors").insertOne({
      _id: vendor,
      owner_email: "owner@example.test",
      status: "approved",
      fssai_verification_status: "verified",
    });
    [customerToken, ownerToken, adminToken] = await Promise.all([
      token(customer, "customer@example.test"),
      token(owner, "owner@example.test", "admin"),
      token(admin, "admin@example.test"),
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

  it("only lets database-backed admins assign a linked account", async () => {
    expect(
      (
        await patchLinkedAccount(
          request("PATCH", ownerToken, { account_id: "acc_vendor" }),
          vendor.toHexString(),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await patchLinkedAccount(
          request("PATCH", adminToken, { account_id: "acc_vendor" }),
          vendor.toHexString(),
        )
      ).status,
    ).toBe(200);
  });

  it("creates one split order, validates payment, and books once across duplicate webhooks", async () => {
    const { lead, quote } = await seed();
    let orderRequest: { amount: number; receipt: string; transfers: [{ on_hold_until: number }] } =
      {
        amount: 0,
        receipt: "",
        transfers: [{ on_hold_until: 0 }],
      };
    const gateway = vi.fn(async (_url: string, options: RequestInit) => {
      orderRequest = JSON.parse(String(options.body));
      await new Promise((resolve) => setTimeout(resolve, 50));
      return Response.json({
        id: "order_test",
        amount: orderRequest["amount"],
        currency: "INR",
        receipt: orderRequest["receipt"],
        transfers: [
          {
            id: "trf_test",
            source: "order_test",
            recipient: "acc_vendor",
            amount: 9450,
            currency: "INR",
            on_hold: true,
            on_hold_until: orderRequest["transfers"][0].on_hold_until,
          },
        ],
      });
    });
    vi.stubGlobal("fetch", gateway);
    expect(
      (await postCheckout(request("POST", ownerToken, { quote_id: quote._id.toHexString() })))
        .status,
    ).toBe(404);
    expect(
      (
        await postCheckout(
          request("POST", customerToken, {
            quote_id: quote._id.toHexString(),
            sample_plate_id: "x",
          }),
        )
      ).status,
    ).toBe(400);
    const responses = await Promise.all([
      postCheckout(request("POST", customerToken, { quote_id: quote._id.toHexString() })),
      postCheckout(request("POST", customerToken, { quote_id: quote._id.toHexString() })),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(gateway).toHaveBeenCalledTimes(1);
    expect(orderRequest).toMatchObject({
      amount: 10500,
      currency: "INR",
      partial_payment: false,
      transfers: [
        {
          account: "acc_vendor",
          amount: 9450,
          on_hold: true,
          on_hold_until: Date.parse("2099-12-29T18:30:00Z") / 1000,
        },
      ],
    });
    const retry = await postCheckout(
      request("POST", customerToken, { quote_id: quote._id.toHexString() }),
    );
    expect(retry.status).toBe(200);
    expect(gateway).toHaveBeenCalledTimes(1);
    const payload = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_test",
            order_id: "order_test",
            amount: 10500,
            currency: "INR",
            status: "captured",
          },
        },
      },
    };
    expect((await postPaymentWebhook(webhook(payload, "bad"))).status).toBe(401);
    const tampered = {
      ...payload,
      payload: { payment: { entity: { ...payload.payload.payment.entity, amount: 1 } } },
    };
    expect((await postPaymentWebhook(webhook(tampered))).status).toBe(409);
    const hooks = await Promise.all([
      postPaymentWebhook(webhook(payload)),
      postPaymentWebhook(webhook({ ...payload, event: "order.paid" })),
    ]);
    expect(hooks.map((response) => response.status)).toEqual([200, 200]);
    expect(await db.collection("bookings").findOne({ rfq_id: lead._id })).toMatchObject({
      gross_amount: 105,
      platform_commission_amount: 10.5,
      caterer_net_amount: 94.5,
      payment_status: "PAID",
      payment_gateway_order_id: "order_test",
      transfer_id: "trf_test",
    });
    expect(await db.collection("rfq_leads").findOne({ _id: lead._id })).toMatchObject({
      status: "BOOKED",
    });
    expect(
      await db
        .collection("rfq_notification_outbox")
        .countDocuments({ rfq_id: lead._id, event: "BOOKING_CONFIRMED" }),
    ).toBe(4);
  });

  it("fails closed after an ambiguous gateway timeout and rejects a past event", async () => {
    const { quote } = await seed();
    const gateway = vi.fn().mockRejectedValue(new Error("gateway timeout"));
    vi.stubGlobal("fetch", gateway);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(
        (await postCheckout(request("POST", customerToken, { quote_id: quote._id.toHexString() })))
          .status,
      ).toBe(500);
      expect(
        (await postCheckout(request("POST", customerToken, { quote_id: quote._id.toHexString() })))
          .status,
      ).toBe(409);
      expect(gateway).toHaveBeenCalledTimes(1);
      const past = await seed("2020-01-01T00:00:00Z");
      expect(
        (
          await postCheckout(
            request("POST", customerToken, { quote_id: past.quote._id.toHexString() }),
          )
        ).status,
      ).toBe(409);
    } finally {
      log.mockRestore();
    }
  });

  it("supports verified manual commission while preserving existing Razorpay orders", async () => {
    const get = (tokenValue: string) =>
      new Request("http://localhost/api/admin/test", {
        headers: { authorization: `Bearer ${tokenValue}` },
      });
    expect(
      (await patchPaymentSettings(request("PATCH", ownerToken, { mode: "MANUAL" }))).status,
    ).toBe(403);
    expect(await (await getPaymentSettings(get(adminToken))).json()).toEqual({ mode: "RAZORPAY" });
    const existing = await seed();
    const gateway = vi.fn(async (_url: string, options: RequestInit) => {
      const input = JSON.parse(String(options.body));
      return Response.json({
        id: "order_mode",
        amount: input.amount,
        currency: "INR",
        receipt: input.receipt,
        transfers: [
          {
            id: "trf_mode",
            source: "order_mode",
            recipient: "acc_vendor",
            amount: 9450,
            currency: "INR",
            on_hold: true,
            on_hold_until: input.transfers[0].on_hold_until,
          },
        ],
      });
    });
    vi.stubGlobal("fetch", gateway);
    expect(
      (
        await postCheckout(
          request("POST", customerToken, { quote_id: existing.quote._id.toHexString() }),
        )
      ).status,
    ).toBe(200);
    expect(
      (await patchPaymentSettings(request("PATCH", adminToken, { mode: "MANUAL" }))).status,
    ).toBe(200);
    const oldRetry = await postCheckout(
      request("POST", customerToken, { quote_id: existing.quote._id.toHexString() }),
    );
    expect(await oldRetry.json()).toMatchObject({ order_id: "order_mode" });
    expect(gateway).toHaveBeenCalledTimes(1);
    const capture = {
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_mode",
            order_id: "order_mode",
            amount: 10500,
            currency: "INR",
            status: "captured",
          },
        },
      },
    };
    expect((await postPaymentWebhook(webhook(capture))).status).toBe(200);
    expect(await db.collection("rfq_leads").findOne({ _id: existing.lead._id })).toMatchObject({
      status: "BOOKED",
    });

    delete process.env["RAZORPAY_KEY_ID"];
    delete process.env["RAZORPAY_KEY_SECRET"];
    const manual = await seed();
    const attempts = await Promise.all([
      postCheckout(request("POST", customerToken, { quote_id: manual.quote._id.toHexString() })),
      postCheckout(request("POST", customerToken, { quote_id: manual.quote._id.toHexString() })),
    ]);
    expect(attempts.every((item) => [200, 409].includes(item.status))).toBe(true);
    const created = await attempts.find((item) => item.status === 200)?.json();
    expect(created).toMatchObject({
      payment_method: "MANUAL_COMMISSION",
      commission_amount_paise: 1050,
      status: "AWAITING_COMMISSION",
    });
    expect(await db.collection("bookings").countDocuments({ rfq_id: manual.lead._id })).toBe(0);
    expect(await db.collection("rfq_leads").findOne({ _id: manual.lead._id })).toMatchObject({
      status: "CATERER_SELECTED",
    });
    expect((await getManualCommissions(get(ownerToken))).status).toBe(403);
    const list = await (await getManualCommissions(get(adminToken))).json();
    expect(list.commissions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ booking_id: created.booking_id, status: "PENDING" }),
      ]),
    );
    expect(
      (
        await postManualCommission(
          request("POST", ownerToken, { reference: "ref-1" }),
          created.booking_id,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await postManualCommission(
          request("POST", adminToken, { reference: "ref-1", amount: 1 }),
          created.booking_id,
        )
      ).status,
    ).toBe(400);
    expect(
      (await patchPaymentSettings(request("PATCH", adminToken, { mode: "RAZORPAY" }))).status,
    ).toBe(200);
    const manualRetry = await postCheckout(
      request("POST", customerToken, { quote_id: manual.quote._id.toHexString() }),
    );
    expect(await manualRetry.json()).toMatchObject({
      payment_method: "MANUAL_COMMISSION",
      booking_id: created.booking_id,
    });
    const confirmations = await Promise.all([
      postManualCommission(request("POST", adminToken, { reference: "ref-1" }), created.booking_id),
      postManualCommission(request("POST", adminToken, { reference: "ref-1" }), created.booking_id),
    ]);
    expect(confirmations.map((item) => item.status)).toEqual([200, 200]);
    expect(
      (
        await postManualCommission(
          request("POST", adminToken, { reference: "other" }),
          created.booking_id,
        )
      ).status,
    ).toBe(409);
    expect(await db.collection("bookings").findOne({ rfq_id: manual.lead._id })).toMatchObject({
      payment_method: "MANUAL_COMMISSION",
      payment_status: "PENDING",
      booking_status: "CONFIRMED",
      gross_amount: 105,
      platform_commission_amount: 10.5,
      payment_gateway_order_id: null,
    });
    expect(
      await db.collection("rfq_manual_commissions").findOne({ _id: manual.lead._id }),
    ).toMatchObject({
      status: "VERIFIED",
      payment_reference: "ref-1",
      verified_by: admin,
    });
    expect(
      await db
        .collection("rfq_notification_outbox")
        .countDocuments({ rfq_id: manual.lead._id, event: "BOOKING_CONFIRMED" }),
    ).toBe(4);
    expect(gateway).toHaveBeenCalledTimes(1);
  });
});
