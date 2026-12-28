import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  collection: vi.fn(),
  verifyPortfolio: vi.fn(),
}));

vi.mock("@/lib/auth.server", () => ({ verifySessionToken: mocks.verify }));
vi.mock("@/lib/mongodb", () => ({ getMongoDb: async () => ({ collection: mocks.collection }) }));
vi.mock("@/lib/portfolio.server", () => ({ verifyPublicPortfolio: mocks.verifyPortfolio }));

import { assignLead, getMyKitchenLeads, recordCommissionPayment, saveKitchenPortfolio, sendBidToCustomer, sendLeadRfq } from "@/lib/mongo-data.server";

const vendorId = new ObjectId();
const otherId = new ObjectId();
const leadId = new ObjectId();
const user = { id: "customer", email: "owner@example.com", role: "user" };
const admin = { ...user, role: "admin" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verify.mockResolvedValue(user);
});

describe("caterer RFQ privacy", () => {
  it("only releases contact to the assigned caterer after approval and payment, and hides declined RFQs", async () => {
    const vendors = [{ _id: vendorId }, { _id: otherId }];
    const base = {
      _id: leadId, event_type: "Event", status: "assigned", assigned_vendor_id: vendorId.toHexString(),
      invited_vendor_ids: [vendorId.toHexString(), otherId.toHexString()], contact_name: "Customer", phone: "1234567890",
      business_name: "Private", user_id: "customer", vendor_bids: [{ vendor_id: otherId.toHexString(), response: "declined" }],
      bid_approval: { vendor_id: vendorId.toHexString(), status: "approved", bid_total: 4000 },
      kitchen_cost: 4000, commission_percent: 10, commission_amount: 400,
      commission_payment_reference: "receipt", commission_paid_at: new Date(), commission_verified_by: "admin@example.com",
    };
    let rows = [{ ...base, settlement_status: "pending" }];
    mocks.collection.mockImplementation((name: string) => name === "vendors"
      ? { find: () => ({ project: () => ({ toArray: async () => vendors }) }) }
      : { find: () => ({ sort: () => ({ toArray: async () => rows }) }) });

    const pending = await getMyKitchenLeads({ token: "token" });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ kitchen_vendor_id: vendorId.toHexString(), phone: null, contact_name: null });
    expect(pending[0]).not.toHaveProperty("business_name");
    expect(pending[0]).not.toHaveProperty("vendor_bids");
    expect(pending[0]).not.toHaveProperty("user_id");

    rows = [{ ...base, settlement_status: "paid" }];
    expect((await getMyKitchenLeads({ token: "token" }))[0]).toMatchObject({ phone: "1234567890", contact_name: "Customer" });
    rows = [{ ...base, settlement_status: "paid", commission_percent: 8 }];
    expect((await getMyKitchenLeads({ token: "token" }))[0]?.phone).toBeNull();
    rows = [{ ...base, settlement_status: "paid", bid_approval: { vendor_id: vendorId.toHexString(), status: "pending_customer", bid_total: 4000 } }];
    expect((await getMyKitchenLeads({ token: "token" }))[0]?.phone).toBeNull();
    rows = [{ ...base, status: "broadcasted", assigned_vendor_id: "", settlement_status: "pending" }];
    const open = await getMyKitchenLeads({ token: "token" });
    expect(open.map((lead) => lead.kitchen_vendor_id)).toEqual([vendorId.toHexString()]);
    expect(open[0]?.phone).toBeNull();
  });
});

describe("booking approval", () => {
  it("rejects direct assignment even for admins", async () => {
    mocks.verify.mockResolvedValue(admin);
    await expect(assignLead({ token: "token", id: leadId.toHexString(), vendorId: vendorId.toHexString() })).rejects.toThrow("customer");
  });

  it("requires an account and sends even below-list bids for customer approval", async () => {
    mocks.verify.mockResolvedValue(admin);
    const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
    const lead = { _id: leadId, status: "broadcasted", user_id: null as string | null, vendor_bids: [{ vendor_id: vendorId.toHexString(), response: "accepted", bid_per_plate: 200, bid_total: 4000 }] };
    const vendor = { price_per_plate: 250, includes_all_setup: false, portfolio_url: "" };
    mocks.collection.mockImplementation((name: string) => name === "leads"
      ? { findOne: async () => lead, updateOne }
      : { findOne: async () => vendor });
    const input = { token: "token", id: leadId.toHexString(), vendorId: vendorId.toHexString() };
    await expect(sendBidToCustomer(input)).rejects.toThrow("customer account");
    lead.user_id = "customer";
    await expect(sendBidToCustomer(input)).rejects.toThrow("portfolio");
    vendor.portfolio_url = "https://drive.google.com/drive/folders/123";
    await expect(sendBidToCustomer(input)).resolves.toEqual({ success: true });
    expect(updateOne.mock.calls[0]?.[1].$set.bid_approval).toMatchObject({ status: "pending_customer", bid_per_plate: 200, portfolio_url: vendor.portfolio_url });
  });

  describe("caterer portfolios", () => {
    it("only updates an approved caterer owned by the verified session", async () => {
      const updateOne = vi.fn().mockResolvedValue({ matchedCount: 0 });
      const findOne = vi.fn().mockResolvedValue(null);
      mocks.collection.mockReturnValue({ findOne, updateOne });
      const request = { token: "token", id: vendorId.toHexString(), url: "https://drive.google.com/drive/folders/123" };
      mocks.verify.mockResolvedValue(null);
      await expect(saveKitchenPortfolio(request)).rejects.toThrow("Unauthorized");
      mocks.verify.mockResolvedValue(user);
      await expect(saveKitchenPortfolio(request)).rejects.toThrow("Forbidden");
      expect(mocks.verifyPortfolio).not.toHaveBeenCalled();
      findOne.mockResolvedValue({ _id: vendorId });
      mocks.verifyPortfolio.mockResolvedValue(false);
      await expect(saveKitchenPortfolio(request)).resolves.toMatchObject({ success: false });
      expect(updateOne).not.toHaveBeenCalled();
      mocks.verifyPortfolio.mockResolvedValue(true);
      await expect(saveKitchenPortfolio(request)).rejects.toThrow("Forbidden");
      expect(updateOne).toHaveBeenCalledWith(
        { _id: vendorId, owner_email: user.email, status: "approved", deleted_at: null },
        { $set: { portfolio_url: request.url, portfolio_verified_at: expect.any(Date) } },
      );
      updateOne.mockResolvedValue({ matchedCount: 1 });
      await expect(saveKitchenPortfolio(request)).resolves.toEqual({ success: true });
    });

    it("invites only selected caterers with valid portfolios", async () => {
      mocks.verify.mockResolvedValue(admin);
      const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
      const vendors = [
        { _id: vendorId, portfolio_url: "https://drive.google.com/drive/folders/123" },
        { _id: otherId, portfolio_url: "https://evil.example/portfolio" },
      ];
      mocks.collection.mockImplementation((name: string) => name === "leads"
        ? { findOne: async () => ({ status: "new" }), updateOne }
        : { find: () => ({ project: () => ({ toArray: async () => vendors }) }) });
      const request = { token: "token", leadId: leadId.toHexString(), vendorIds: [vendorId.toHexString(), otherId.toHexString()] };
      await expect(sendLeadRfq(request)).resolves.toEqual({ success: true, invitedVendorIds: [vendorId.toHexString()] });
      expect(updateOne.mock.calls[0]?.[1].$addToSet.invited_vendor_ids.$each).toEqual([vendorId.toHexString()]);
      vendors[0]!.portfolio_url = "";
      await expect(sendLeadRfq(request)).rejects.toThrow("portfolio");
    });
  });

  it("requires an admin and a qualifying booking before recording payment", async () => {
    await expect(recordCommissionPayment({ token: "token", id: leadId.toHexString(), reference: "receipt" })).rejects.toThrow("Forbidden");
    mocks.verify.mockResolvedValue(admin);
    const updateOne = vi.fn().mockResolvedValue({ matchedCount: 0 });
    mocks.collection.mockReturnValue({ updateOne });
    await expect(recordCommissionPayment({ token: "token", id: leadId.toHexString(), reference: "receipt" })).rejects.toThrow("approved booking");
    expect(updateOne.mock.calls[0]?.[0]).toMatchObject({ deleted_at: null, "bid_approval.status": "approved", settlement_status: "pending", commission_percent: 10 });
  });
});
