import { ObjectId } from "mongodb";
import type { z } from "zod";
import { verifySessionToken } from "./auth.server";
import { getMongoDb } from "./mongodb";
import type { moderateReviewSchema, submitReviewSchema } from "./reviews.functions";

type Review = {
  user_id: string;
  name: string;
  text: string;
  rating: number;
  status: "pending" | "approved" | "rejected";
  created_at: Date;
  moderated_at?: Date;
  moderated_by?: string;
};

async function requireAdmin(token: string | null | undefined) {
  const user = await verifySessionToken(token);
  if (!user || user.role !== "admin") throw new Error("Forbidden");
  return user;
}

export async function getPublicReviews() {
  const db = await getMongoDb();
  const reviews = await db
    .collection<Review>("reviews")
    .find({ status: "approved" })
    .sort({ created_at: -1 })
    .toArray();
  return reviews.map((review) => ({
    id: review._id.toHexString(),
    name: review.name,
    text: review.text,
    rating: review.rating,
  }));
}

export async function submitReview(data: z.infer<typeof submitReviewSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  await db.collection<Review>("reviews").insertOne({
    user_id: user.id,
    name: data.name,
    text: data.text,
    rating: data.rating,
    status: "pending",
    created_at: new Date(),
  });
  return { success: true } as const;
}

export async function getAdminReviews(data: { token?: string | null | undefined }) {
  await requireAdmin(data.token);
  const db = await getMongoDb();
  const reviews = await db
    .collection<Review>("reviews")
    .find({})
    .sort({ created_at: -1 })
    .toArray();
  return reviews.map((review) => ({
    id: review._id.toHexString(),
    name: review.name,
    text: review.text,
    rating: review.rating,
    status: review.status,
    createdAt: review.created_at.toISOString(),
  }));
}

export async function moderateReview(data: z.infer<typeof moderateReviewSchema>) {
  const admin = await requireAdmin(data.token);
  const db = await getMongoDb();
  const result = await db
    .collection<Review>("reviews")
    .updateOne(
      { _id: new ObjectId(data.id) },
      { $set: { status: data.status, moderated_at: new Date(), moderated_by: admin.id } },
    );
  if (!result.matchedCount) throw new Error("Review not found");
  return { success: true } as const;
}
