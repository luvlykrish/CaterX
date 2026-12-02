import { describe, expect, it } from "vitest";
import { kitchenCost } from "@/lib/pricing";

describe("kitchen cost", () => {
  it("calculates event cost from the kitchen's actual per-plate rate", () => {
    expect(kitchenCost(320, 125)).toBe(40000);
  });
});