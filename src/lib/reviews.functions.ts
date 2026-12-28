import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const submitReviewSchema = z.object({
  token: z.string().nullable().optional(),
  name: z.string().trim().min(1).max(80),
  text: z.string().trim().min(10).max(1000),
  rating: z.number().int().min(1).max(5),
});

export const moderateReviewSchema = z.object({
  token: z.string().nullable().optional(),
  id: z.string().regex(/^[a-f\d]{24}$/i),
  status: z.enum(["approved", "rejected"]),
});

export const getPublicReviews = createServerFn({ method: "GET" }).handler(async () =>
  (await import("./reviews.server")).getPublicReviews(),
);
export const submitReview = createServerFn({ method: "POST" })
  .validator((input) => submitReviewSchema.parse(input))
  .handler(async ({ data }) => (await import("./reviews.server")).submitReview(data));
export const getAdminReviews = createServerFn({ method: "POST" })
  .validator((input) => z.object({ token: z.string().nullable().optional() }).parse(input))
  .handler(async ({ data }) => (await import("./reviews.server")).getAdminReviews(data));
export const moderateReview = createServerFn({ method: "POST" })
  .validator((input) => moderateReviewSchema.parse(input))
  .handler(async ({ data }) => (await import("./reviews.server")).moderateReview(data));
