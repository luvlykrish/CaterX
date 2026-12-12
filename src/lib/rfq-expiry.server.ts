import type { Db } from "mongodb";

export async function expireRfqs(db: Db, now = new Date()): Promise<number> {
  const result = await db.collection("rfq_leads").updateMany(
    { status: { $in: ["OPEN", "QUOTING_CLOSED"] }, expires_at: { $lte: now } },
    { $set: { status: "EXPIRED" }, $inc: { quote_version: 1 } },
  );
  return result.modifiedCount;
}
