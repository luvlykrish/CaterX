// @vitest-environment node
import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  records: [] as Array<{
    _id: import("mongodb").ObjectId;
    user_id: string;
    name: string;
    text: string;
    rating: number;
    status: string;
    created_at: Date;
    moderated_by?: string;
  }>,
}));

vi.mock("@/lib/auth.server", () => ({
  verifySessionToken: async (token: string | null) =>
    token === "admin"
      ? { id: "admin-id", email: "admin@example.test", role: "admin" }
      : token === "user"
        ? { id: "user-id", email: "user@example.test", role: "user" }
        : null,
}));
vi.mock("@/lib/mongodb", () => ({
  getMongoDb: async () => ({
    collection: () => ({
      find: (filter: { status?: string }) => ({
        sort: () => ({
          toArray: async () =>
            state.records.filter((record) => !filter.status || record.status === filter.status),
        }),
      }),
      insertOne: async (record: Omit<(typeof state.records)[number], "_id">) => {
        state.records.push({ ...record, _id: new ObjectId() });
      },
      updateOne: async (
        filter: { _id: ObjectId },
        update: { $set: { status: string; moderated_by: string } },
      ) => {
        const record = state.records.find((item) => item._id.equals(filter._id));
        if (!record) return { matchedCount: 0 };
        Object.assign(record, update.$set);
        return { matchedCount: 1 };
      },
    }),
  }),
}));

import {
  getAdminReviews,
  getPublicReviews,
  moderateReview,
  submitReview,
} from "@/lib/reviews.server";
import { moderateReviewSchema, submitReviewSchema } from "@/lib/reviews.functions";

beforeEach(() => {
  state.records = [];
});

describe("customer reviews", () => {
  const input = { token: "user", name: "Customer", text: "The food was enjoyable.", rating: 4 };

  it("only accepts verified sessions and keeps new reviews private until approved", async () => {
    await expect(submitReview({ ...input, token: null })).rejects.toThrow("Unauthorized");
    await submitReview(input);
    expect(await getPublicReviews()).toEqual([]);
    expect(state.records[0]).toMatchObject({ user_id: "user-id", status: "pending" });
    await expect(getAdminReviews({ token: "user" })).rejects.toThrow("Forbidden");
    const id = state.records[0]!._id.toHexString();
    await expect(moderateReview({ token: "user", id, status: "approved" })).rejects.toThrow(
      "Forbidden",
    );
    await moderateReview({ token: "admin", id, status: "approved" });
    expect(await getPublicReviews()).toEqual([
      { id, name: "Customer", text: input.text, rating: 4 },
    ]);
    await moderateReview({ token: "admin", id, status: "rejected" });
    expect(await getPublicReviews()).toEqual([]);
    expect(state.records[0]?.moderated_by).toBe("admin-id");
  });

  it("validates public inputs and reports missing reviews", async () => {
    expect(submitReviewSchema.safeParse({ ...input, rating: 0 }).success).toBe(false);
    expect(submitReviewSchema.safeParse({ ...input, text: "  " }).success).toBe(false);
    expect(
      moderateReviewSchema.safeParse({ token: "admin", id: "invalid", status: "approved" }).success,
    ).toBe(false);
    await expect(
      moderateReview({ token: "admin", id: new ObjectId().toHexString(), status: "approved" }),
    ).rejects.toThrow("Review not found");
  });
});
