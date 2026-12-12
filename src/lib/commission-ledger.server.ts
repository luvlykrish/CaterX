import { ObjectId, type Db, type Document } from "mongodb";
import { z } from "zod";
import { RfqApiError } from "./rfq-api.server";

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid date");

export const commissionQuery = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
    caterer_id: z
      .string()
      .regex(/^[a-fA-F0-9]{24}$/)
      .optional(),
    payout_status: z
      .enum(["UNKNOWN", "ON_HOLD", "PENDING", "SETTLED", "FAILED", "REVERSED"])
      .optional(),
    cursor: z
      .string()
      .regex(/^[a-fA-F0-9]{24}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, "Invalid date range");

type CommissionQuery = z.infer<typeof commissionQuery>;

export async function listCommissions(db: Db, query: CommissionQuery) {
  const created: Document = {};
  if (query.from) created["$gte"] = new Date(`${query.from}T00:00:00.000Z`);
  if (query.to)
    created["$lt"] = new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86400000);
  const match: Document = {
    payment_status: { $in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] },
    ...(Object.keys(created).length ? { created_at: created } : {}),
    ...(query.caterer_id ? { caterer_id: new ObjectId(query.caterer_id) } : {}),
  };
  const pipeline: Document[] = [
    { $match: match },
    {
      $lookup: {
        from: "rfq_payout_snapshots",
        localField: "_id",
        foreignField: "_id",
        as: "payout",
      },
    },
    { $set: { payout: { $arrayElemAt: ["$payout", 0] } } },
    { $set: { payout_status: { $ifNull: ["$payout.status", "UNKNOWN"] } } },
    ...(query.payout_status ? [{ $match: { payout_status: query.payout_status } }] : []),
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              gmv: {
                $sum: {
                  $cond: [{ $eq: ["$payment_status", "PAID"] }, { $toDecimal: "$gross_amount" }, 0],
                },
              },
              revenue: {
                $sum: {
                  $cond: [
                    { $eq: ["$payment_status", "PAID"] },
                    { $toDecimal: "$platform_commission_amount" },
                    0,
                  ],
                },
              },
              refunded: {
                $sum: {
                  $cond: [
                    { $eq: ["$payment_status", "REFUNDED"] },
                    { $toDecimal: "$gross_amount" },
                    0,
                  ],
                },
              },
              pending: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$payment_status", "PAID"] },
                        { $in: ["$payout_status", ["ON_HOLD", "PENDING"]] },
                      ],
                    },
                    { $toDecimal: "$caterer_net_amount" },
                    0,
                  ],
                },
              },
              unknown: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$payment_status", "PAID"] },
                        { $eq: ["$payout_status", "UNKNOWN"] },
                      ],
                    },
                    { $toDecimal: "$caterer_net_amount" },
                    0,
                  ],
                },
              },
              partial_count: {
                $sum: { $cond: [{ $eq: ["$payment_status", "PARTIALLY_REFUNDED"] }, 1, 0] },
              },
            },
          },
        ],
        rows: [
          ...(query.cursor ? [{ $match: { _id: { $lt: new ObjectId(query.cursor) } } }] : []),
          { $sort: { _id: -1 } },
          { $limit: query.limit + 1 },
          {
            $lookup: {
              from: "vendors",
              localField: "caterer_id",
              foreignField: "_id",
              as: "vendor",
            },
          },
          { $set: { vendor: { $arrayElemAt: ["$vendor", 0] } } },
          {
            $project: {
              gross_amount: 1,
              platform_commission_amount: 1,
              caterer_net_amount: 1,
              payment_status: 1,
              booking_status: 1,
              created_at: 1,
              caterer_id: 1,
              payout_status: 1,
              payout_checked_at: "$payout.checked_at",
              caterer_name: "$vendor.kitchen_name",
            },
          },
        ],
      },
    },
  ];
  const [result] = await db.collection("bookings").aggregate(pipeline).toArray();
  if (!result) throw new RfqApiError(500, "Unable to calculate commission ledger");
  const rows = result["rows"] as Document[];
  const total = (result["totals"] as Document[])[0];
  return {
    totals: {
      gmv: Number(total?.["gmv"] ?? 0),
      platform_revenue: Number(total?.["revenue"] ?? 0),
      processed_refunds: Number(total?.["refunded"] ?? 0),
      pending_payouts: Number(total?.["pending"] ?? 0),
      unknown_payouts: Number(total?.["unknown"] ?? 0),
      partial_refunds_requiring_reconciliation: total?.["partial_count"] ?? 0,
    },
    bookings: rows.slice(0, query.limit).map((row) => ({
      id: row["_id"].toHexString(),
      caterer_id: row["caterer_id"].toHexString(),
      caterer_name: row["caterer_name"] ?? null,
      gross_amount: row["gross_amount"],
      platform_commission_amount: row["platform_commission_amount"],
      caterer_net_amount: row["caterer_net_amount"],
      payment_status: row["payment_status"],
      booking_status: row["booking_status"],
      payout_status: row["payout_status"],
      payout_checked_at: row["payout_checked_at"]?.toISOString() ?? null,
      created_at: row["created_at"].toISOString(),
    })),
    next_cursor:
      rows.length > query.limit ? (rows[query.limit - 1]?.["_id"].toHexString() ?? null) : null,
  };
}

const transferSchema = z.object({
  id: z.string(),
  source: z.string(),
  recipient: z.string(),
  amount: z.number().int(),
  currency: z.literal("INR"),
  amount_reversed: z.number().int().nonnegative(),
  status: z.enum(["created", "pending", "processed", "failed", "reversed", "partially_reversed"]),
  settlement_status: z.enum(["pending", "on_hold", "settled"]).nullable(),
});

export async function syncPayout(db: Db, bookingId: ObjectId) {
  const startedAt = new Date();
  const booking = await db.collection("bookings").findOne({ _id: bookingId });
  if (!booking) throw new RfqApiError(404, "Booking not found");
  const intent = await db.collection("rfq_checkout_intents").findOne({
    booking_id: bookingId,
    state: "READY",
  });
  if (
    !intent ||
    typeof intent["payment_id"] !== "string" ||
    typeof intent["transfer_id"] !== "string" ||
    typeof intent["order_id"] !== "string"
  ) {
    throw new RfqApiError(409, "Booking has no captured Razorpay transfer");
  }
  const key = process.env["RAZORPAY_KEY_ID"]?.trim();
  const secret = process.env["RAZORPAY_KEY_SECRET"]?.trim();
  if (!key || !secret) throw new RfqApiError(503, "Payment gateway is not configured");
  const response = await fetch(
    `https://api.razorpay.com/v1/transfers/${encodeURIComponent(intent["transfer_id"])}`,
    {
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new RfqApiError(
      502,
      `Unable to retrieve payout status from Razorpay (${response.status})`,
    );
  const parsed = transferSchema.safeParse(await response.json());
  if (!parsed.success) throw new RfqApiError(502, "Invalid Razorpay transfer response");
  const transfer = parsed.data;
  if (
    transfer.id !== intent["transfer_id"] ||
    ![intent["order_id"], intent["payment_id"]].includes(transfer.source) ||
    transfer.recipient !== intent["account_id"] ||
    transfer.amount !== intent["net_paise"] ||
    transfer.amount_reversed > transfer.amount
  ) {
    throw new RfqApiError(502, "Razorpay transfer does not match the booking");
  }
  const status =
    transfer.status === "failed"
      ? "FAILED"
      : transfer.status === "reversed"
        ? "REVERSED"
        : transfer.status === "partially_reversed" || transfer.amount_reversed > 0
          ? "UNKNOWN"
          : transfer.settlement_status === "settled"
            ? "SETTLED"
            : transfer.settlement_status === "on_hold"
              ? "ON_HOLD"
              : transfer.status === "created" ||
                  transfer.status === "pending" ||
                  transfer.settlement_status === "pending"
                ? "PENDING"
                : "UNKNOWN";
  const checkedAt = new Date();
  const canReplace = { $lte: [{ $ifNull: ["$checked_at", new Date(0)] }, startedAt] };
  const snapshot = await db.collection("rfq_payout_snapshots").findOneAndUpdate(
    { _id: bookingId },
    [
      {
        $set: {
          status: { $cond: [canReplace, status, "$status"] },
          checked_at: { $cond: [canReplace, checkedAt, "$checked_at"] },
          amount_reversed_paise: {
            $cond: [canReplace, transfer.amount_reversed, "$amount_reversed_paise"],
          },
        },
      },
    ],
    { upsert: true, returnDocument: "after" },
  );
  if (!snapshot) throw new Error("Unable to persist payout status");
  return {
    booking_id: bookingId.toHexString(),
    status: snapshot["status"],
    checked_at: snapshot["checked_at"].toISOString(),
  };
}
