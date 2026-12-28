// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  vendors: [] as Array<{ city?: string }>,
  events: 0,
  find: vi.fn(),
  countDocuments: vi.fn(),
}));

vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => ({
    collection: (name: string) => {
      if (name === "vendors")
        return {
          find: state.find.mockReturnValue({
            project: () => ({ toArray: async () => state.vendors }),
          }),
        };
      if (name === "leads")
        return {
          countDocuments: state.countDocuments.mockImplementation(async () => state.events),
        };
      throw new Error(`Unexpected collection: ${name}`);
    },
  }),
}));

import { getPublicStats } from "@/lib/mongo-data.server";

describe("public statistics", () => {
  beforeEach(() => {
    state.vendors = [];
    state.events = 0;
    state.find.mockClear();
    state.countDocuments.mockClear();
  });

  it("uses the baseline when there are no recorded events or approved caterers", async () => {
    expect(await getPublicStats()).toEqual({ eventCount: 25, kitchenCount: 10, cities: [] });
  });

  it("adds live counts while retaining the existing filters and city deduplication", async () => {
    state.vendors = [{ city: " Noida " }, { city: "noida" }, { city: "Delhi" }];
    state.events = 4;

    expect(await getPublicStats()).toEqual({
      eventCount: 29,
      kitchenCount: 13,
      cities: ["Delhi", "Noida"],
    });
    expect(state.find).toHaveBeenCalledWith({ status: "approved", deleted_at: null });
    expect(state.countDocuments).toHaveBeenCalledWith({
      deleted_at: null,
      status: { $in: ["assigned", "deposit", "completed"] },
    });
  });
});
