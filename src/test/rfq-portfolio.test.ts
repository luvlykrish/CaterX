// @vitest-environment node
import { ObjectId, type Db } from "mongodb";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rfq-notifications.server", () => ({
  catererNotifications: async () => [],
  customerNotifications: async () => [],
}));

import { createRfq } from "@/lib/rfq-api.server";
import { listRfqQuotes } from "@/lib/rfq-decisions.server";

describe("RFQ portfolio sharing", () => {
  it("only creates new invitations for matched caterers with valid portfolios", async () => {
    const eligible = new ObjectId();
    const vendors = [
      { _id: eligible, portfolio_url: "https://drive.google.com/drive/folders/123" },
      { _id: new ObjectId() },
      { _id: new ObjectId(), portfolio_url: "https://example.test/portfolio" },
    ];
    const insertMany = vi.fn().mockResolvedValue({});
    const db = {
      client: {
        withSession: async (run: (session: object) => Promise<unknown>) =>
          run({ withTransaction: async (callback: () => Promise<unknown>) => callback() }),
      },
      collection: (name: string) => {
        if (name === "vendors") return { find: () => ({ toArray: async () => vendors }) };
        if (name === "rfq_invitations") return { insertMany };
        if (name === "rfq_leads") return { insertOne: async () => ({}) };
        throw new Error(`Unexpected collection: ${name}`);
      },
    } as unknown as Db;
    const result = await createRfq(
      db,
      { id: new ObjectId().toHexString(), email: "customer@example.test" },
      {
        event_date: "2099-12-30",
        event_type: "Lunch",
        city: "Noida",
        guest_count: 100,
        cuisine_preferences: [],
        budget_min: 100,
        budget_max: 500,
      },
    );
    expect(result.invited_count).toBe(1);
    expect(insertMany).toHaveBeenCalledWith(
      [expect.objectContaining({ caterer_id: eligible })],
      expect.anything(),
    );
  });

  it("returns only a validated portfolio with customer-visible quote details", async () => {
    const vendorId = new ObjectId();
    const quoteId = new ObjectId();
    let portfolio = "https://drive.google.com/drive/folders/123";
    const db = {
      collection: (name: string) => {
        if (name === "rfq_leads") return { findOne: async () => ({}) };
        if (name === "rfq_quotes")
          return {
            find: () => ({
              sort: () => ({
                limit: () => ({
                  toArray: async () => [
                    {
                      _id: quoteId,
                      caterer_id: vendorId,
                      valid_until: new Date(),
                      created_at: new Date(),
                    },
                  ],
                }),
              }),
            }),
          };
        if (name === "vendors")
          return {
            find: () => ({
              project: () => ({
                toArray: async () => [
                  {
                    _id: vendorId,
                    kitchen_name: "Kitchen",
                    portfolio_url: portfolio,
                  },
                ],
              }),
            }),
          };
        return { aggregate: () => ({ toArray: async () => [] }) };
      },
    } as unknown as Db;
    const args = [
      db,
      { id: new ObjectId().toHexString(), email: "customer@example.test" },
      new ObjectId(),
      { limit: 20 },
    ] as const;
    expect((await listRfqQuotes(...args)).quotes[0]?.caterer.portfolio_url).toBe(portfolio);
    portfolio = "https://example.test/not-drive";
    expect((await listRfqQuotes(...args)).quotes[0]?.caterer.portfolio_url).toBeNull();
  });
});
