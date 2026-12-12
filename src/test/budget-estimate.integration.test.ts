// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { SignJWT } from "jose";
import { leadSchema, type EstimateRateCardInput } from "@/lib/mongo-data.functions";
import type { BudgetCriteria } from "@/lib/pricing";

const state = vi.hoisted(() => ({ db: null as Db | null }));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => {
    if (!state.db) throw new Error("Missing test database");
    return state.db;
  },
}));

import { createLead, deleteEstimateRateCard, getBudgetEstimate, saveEstimateRateCard } from "@/lib/mongo-data.server";

const uri = process.env["RFQ_TEST_MONGODB_URI"];
describe.skipIf(!uri)("budget estimates with MongoDB", () => {
  const client = new MongoClient(uri ?? "mongodb://127.0.0.1:27017");
  const databaseName = `caterx_budget_test_${new ObjectId().toHexString()}`;
  const ownerId = new ObjectId();
  const otherId = new ObjectId();
  const unverifiedId = new ObjectId();
  const vendorIds = Array.from({ length: 10 }, () => new ObjectId());
  const originalSecret = process.env["SESSION_SECRET"];
  let db: Db;
  let ownerToken: string;
  let otherToken: string;
  let unverifiedToken: string;
  const criteria: BudgetCriteria = { city: "noida", eventDate: "2099-06-01", guests: 100, eventType: "House Party", diet: "Pure Veg", format: "Full Buffet", setup: "all_setup" };
  const card: EstimateRateCardInput = {
    eventType: "House Party", diet: "Pure Veg", format: "Full Buffet", setup: "all_setup",
    minGuests: 20, maxGuests: 200, pricePerPlate: 300, deliveryCharge: 100,
    taxIncluded: false, taxPercent: 5, menuDescription: "Buffet and service", validFrom: "2099-01-01", validUntil: "2099-12-31",
  };
  const tokenFor = (id: ObjectId, email: string) => new SignJWT({ email, role: "admin" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(id.toHexString()).setExpirationTime("1h")
    .sign(new TextEncoder().encode("budget-test-session-secret"));
  const lead = () => leadSchema.parse({
    token: ownerToken, contact_name: "Customer", business_name: null, phone: "9999999999", event_date: criteria.eventDate,
    city: "Noida", location: "Sector 1, Noida", guests: 100, event_type: criteria.eventType, diet: criteria.diet,
    meal_format: criteria.format, setup: criteria.setup, whatsapp_optin: false, price_min: 1, price_max: 1,
  });

  beforeAll(async () => {
    process.env["SESSION_SECRET"] = "budget-test-session-secret";
    await client.connect();
    db = client.db(databaseName);
    state.db = db;
    await db.collection("users").insertMany([
      { _id: ownerId, email: "owner@example.test", email_verified: true },
      { _id: otherId, email: "other@example.test", email_verified: true },
      { _id: unverifiedId, email: "unverified@example.test", email_verified: false },
    ]);
    await db.collection("vendors").insertMany(vendorIds.map((_id) => ({
      _id, city: "Noida", capacity: 100, owner_email: "owner@example.test", status: "approved", fssai_verification_status: "verified",
    })));
    [ownerToken, otherToken, unverifiedToken] = await Promise.all([
      tokenFor(ownerId, "owner@example.test"), tokenFor(otherId, "other@example.test"), tokenFor(unverifiedId, "unverified@example.test"),
    ]);
  });

  afterAll(async () => {
    if (db) await db.dropDatabase();
    state.db = null;
    if (originalSecret === undefined) delete process.env["SESSION_SECRET"]; else process.env["SESSION_SECRET"] = originalSecret;
    await client.close();
  });

  it("restricts changes to the verified owner of an approved caterer", async () => {
    const request = { vendorId: vendorIds[0]!.toHexString(), card };
    await expect(saveEstimateRateCard({ ...request, token: otherToken })).rejects.toThrow();
    await expect(saveEstimateRateCard({ ...request, token: unverifiedToken })).rejects.toThrow();
    await db.collection("vendors").updateOne({ _id: vendorIds[0]! }, { $set: { status: "pending" } });
    await expect(saveEstimateRateCard({ ...request, token: ownerToken })).rejects.toThrow();
    await db.collection("vendors").updateOne({ _id: vendorIds[0]! }, { $set: { status: "approved" } });
    expect(await saveEstimateRateCard({ ...request, token: ownerToken })).toEqual({ success: true });
    const vendor = await db.collection("vendors").findOne({ _id: vendorIds[0]! });
    const cardId = vendor!["estimate_rate_cards"][0].id as string;
    await expect(deleteEstimateRateCard({ vendorId: request.vendorId, cardId, token: otherToken })).rejects.toThrow();
    await saveEstimateRateCard({ ...request, cardId, token: ownerToken, card: { ...card, pricePerPlate: 350 } });
    expect((await db.collection("vendors").findOne({ _id: vendorIds[0]! }))!["estimate_rate_cards"][0].pricePerPlate).toBe(350);
    await deleteEstimateRateCard({ vendorId: request.vendorId, cardId, token: ownerToken });
  });

  it("only creates proposal leads for a verified session and records its owner", async () => {
    const expiredToken = await new SignJWT({ email: "owner@example.test" })
      .setProtectedHeader({ alg: "HS256" }).setSubject(ownerId.toHexString()).setExpirationTime("1 second ago")
      .sign(new TextEncoder().encode("budget-test-session-secret"));
    const before = await db.collection("leads").countDocuments();
    for (const token of [null, "invalid", expiredToken, unverifiedToken]) {
      await expect(createLead({ ...lead(), token })).rejects.toThrow("Unauthorized");
    }
    expect(await db.collection("leads").countDocuments()).toBe(before);
    const result = await createLead(lead());
    expect((await db.collection("leads").findOne({ _id: new ObjectId(result.id) }))?.["user_id"]).toBe(ownerId.toHexString());
  });

  it("uses the lowest eligible rate or the standard fallback and stores the server-computed source", async () => {
    for (const id of vendorIds.slice(0, 9)) await saveEstimateRateCard({ vendorId: id.toHexString(), card, token: ownerToken });
    await saveEstimateRateCard({ vendorId: vendorIds[0]!.toHexString(), card, token: ownerToken });
    expect(await getBudgetEstimate(criteria)).toEqual({ min: 316.05, max: 316.05, totalMin: 31605, totalMax: 31605, source: "lowest_rate" });
    const lowestLead = await createLead(lead());
    expect(lowestLead.estimate.source).toBe("lowest_rate");
    const savedLowest = await db.collection("leads").findOne({ _id: new ObjectId(lowestLead.id) });
    expect(savedLowest?.["price_min"]).toBe(316.05);
    expect(savedLowest?.["price_estimate_source"]).toBe("lowest_rate");

    await saveEstimateRateCard({ vendorId: vendorIds[9]!.toHexString(), card, token: ownerToken });
    expect(await getBudgetEstimate(criteria)).toEqual({ min: 316.05, max: 316.05, totalMin: 31605, totalMax: 31605, source: "rate_range" });
    const estimatedLead = await createLead(lead());
    expect((await db.collection("leads").findOne({ _id: new ObjectId(estimatedLead.id) }))?.["price_min"]).toBe(316.05);

    for (const change of [{ city: "Delhi" }, { capacity: 99 }, { status: "pending" }, { fssai_verification_status: "pending" }, { deleted_at: new Date() }]) {
      await db.collection("vendors").updateOne({ _id: vendorIds[9]! }, { $set: change });
      expect((await getBudgetEstimate(criteria)).source).toBe("lowest_rate");
      await db.collection("vendors").updateOne({ _id: vendorIds[9]! }, { $set: { city: "Noida", capacity: 100, status: "approved", fssai_verification_status: "verified", deleted_at: null } });
    }
    expect((await getBudgetEstimate({ ...criteria, city: "DELHI" })).source).toBe("standard");
    await db.collection("vendors").updateMany({}, { $set: { status: "pending" } });
    const fallbackLead = await createLead(lead());
    const savedFallback = await db.collection("leads").findOne({ _id: new ObjectId(fallbackLead.id) });
    expect(fallbackLead.estimate.source).toBe("standard");
    expect(savedFallback?.["price_estimate_source"]).toBe("standard");
    expect(savedFallback?.["price_min"]).toBe(480);
  });
});
