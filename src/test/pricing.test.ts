import { describe, expect, it } from "vitest";
import { estimate, kitchenCost, type BudgetCriteria, type EstimateRateCard } from "@/lib/pricing";
import { estimateRateCardSchema } from "@/lib/mongo-data.functions";

describe("kitchen cost", () => {
  it("calculates event cost from the kitchen's actual per-plate rate", () => {
    expect(kitchenCost(320, 125)).toBe(40000);
  });

  describe("customer budget estimate", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    const criteria: BudgetCriteria = { city: "Noida", eventDate: "2027-01-20", guests: 100, eventType: "House Party", diet: "Pure Veg", format: "Full Buffet", setup: "all_setup" };
    const card: EstimateRateCard = {
      id: "card", eventType: "House Party", diet: "Pure Veg", format: "Full Buffet", setup: "all_setup",
      minGuests: 50, maxGuests: 150, pricePerPlate: 300, deliveryCharge: 100,
      taxIncluded: false, taxPercent: 5, menuDescription: "Buffet and service", validFrom: "2027-01-01",
      validUntil: "2027-02-01", updatedAt: now,
    };
    const cards = (count: number, override: Partial<EstimateRateCard> = {}) =>
      Array.from({ length: count }, () => [{ ...card, ...override }]);

    it("uses the earlier formula when no comparable rate exists", () => {
      expect(estimate(criteria, [], now)).toEqual({ min: 480, max: 610, totalMin: 48000, totalMax: 61000, source: "standard" });
      expect(estimate({ ...criteria, eventType: "Corporate Lunch", diet: "Non-Veg Mix", format: "Thali Box", setup: "food", guests: 350 }, [], now))
        .toEqual({ min: 270, max: 350, totalMin: 94500, totalMax: 122500, source: "standard" });
    });

    it("uses the lowest eligible rate with fewer than ten distinct caterers", () => {
      const cheaper = { ...card, pricePerPlate: 200 };
      const expected = { min: 211.05, max: 211.05, totalMin: 21105, totalMax: 21105, source: "lowest_rate" };
      expect(estimate(criteria, [[cheaper], ...cards(8)], now)).toEqual(expected);
      expect(estimate(criteria, [[cheaper, ...cards(10).flat()], ...cards(8)], now)).toEqual(expected);
      expect(estimate(criteria, cards(10), now)).toEqual({ min: 316.05, max: 316.05, totalMin: 31605, totalMax: 31605, source: "rate_range" });
    });

    it("uses the middle half of one applicable customer price per caterer", () => {
      const offers = Array.from({ length: 10 }, (_, index) => [{ ...card, pricePerPlate: (index + 1) * 100, deliveryCharge: 0, taxIncluded: true, taxPercent: 0 }]);
      offers[0]!.push({ ...offers[0]![0]!, pricePerPlate: 5000 });
      expect(estimate(criteria, offers, now)).toEqual({ min: 325, max: 775, totalMin: 32500, totalMax: 77500, source: "rate_range" });
    });

    it("excludes stale, future-updated, date-inapplicable and mismatched cards", () => {
      const boundary = new Date(now.getTime() - 30 * 86400000);
      expect(estimate(criteria, cards(10, { updatedAt: boundary }), now).source).toBe("rate_range");
      for (const override of [
        { updatedAt: new Date(boundary.getTime() - 1) },
        { updatedAt: new Date(now.getTime() + 1) },
        { validUntil: "2027-01-19" },
        { minGuests: 101 },
        { diet: "Non-Veg Mix" as const },
        { setup: "food" as const },
      ]) {
        expect(estimate(criteria, [...cards(9), ...cards(1, { ...override, pricePerPlate: 50 })], now))
          .toEqual({ min: 316.05, max: 316.05, totalMin: 31605, totalMax: 31605, source: "lowest_rate" });
        expect(estimate(criteria, cards(1, override), now).source).toBe("standard");
      }
    });

    it("rejects contradictory or invalid rate-card input", () => {
      expect(estimateRateCardSchema.safeParse({ ...card, maxGuests: 49 }).success).toBe(false);
      expect(estimateRateCardSchema.safeParse({ ...card, validUntil: "2027-02-30" }).success).toBe(false);
      expect(estimateRateCardSchema.safeParse({ ...card, taxIncluded: true, taxPercent: 5 }).success).toBe(false);
    });
  });
});