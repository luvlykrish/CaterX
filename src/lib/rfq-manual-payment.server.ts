import { ObjectId, type ClientSession, type Db } from "mongodb";
import { z } from "zod";
import { RfqApiError } from "./rfq-api.server";
import { newBooking, type RfqLead, type RfqQuote } from "./rfq-models";
import { catererNotifications, customerNotifications } from "./rfq-notifications.server";

const settingsId = new ObjectId("000000000000000000000001");
export const paymentModeInput = z.object({ mode: z.enum(["RAZORPAY", "MANUAL"]) }).strict();
export const manualReferenceInput = z
  .object({ reference: z.string().trim().min(1).max(200) })
  .strict();
export const manualPageInput = z
  .object({
    status: z.enum(["PENDING", "VERIFIED"]).optional(),
    cursor: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

type PaymentMode = z.infer<typeof paymentModeInput>["mode"];
interface PaymentSettings {
  _id: ObjectId;
  mode: PaymentMode;
  version: number;
  updated_at: Date;
  updated_by: ObjectId | null;
}

export interface ManualCommission {
  _id: ObjectId;
  quote_id: ObjectId;
  booking_id: ObjectId;
  customer_id: ObjectId;
  caterer_id: ObjectId;
  gross_amount: number;
  commission_paise: number;
  status: "PENDING" | "VERIFIED";
  created_at: Date;
  verified_at: Date | null;
  verified_by: ObjectId | null;
  payment_reference: string | null;
}

function checkedMode(value: unknown): PaymentMode {
  const parsed = paymentModeInput.safeParse({ mode: value });
  if (!parsed.success) throw new Error("Invalid stored payment mode");
  return parsed.data.mode;
}

export async function getPaymentMode(db: Db) {
  const settings = await db
    .collection<PaymentSettings>("rfq_payment_settings")
    .findOne({ _id: settingsId });
  return { mode: settings ? checkedMode(settings.mode) : ("RAZORPAY" as const) };
}

export async function setPaymentMode(db: Db, mode: PaymentMode, adminId: ObjectId) {
  const settings = await db
    .collection<PaymentSettings>("rfq_payment_settings")
    .findOneAndUpdate(
      { _id: settingsId },
      { $set: { mode, updated_at: new Date(), updated_by: adminId }, $inc: { version: 1 } },
      { upsert: true, returnDocument: "after" },
    );
  if (!settings) throw new Error("Unable to update payment mode");
  return { mode: checkedMode(settings.mode) };
}

export async function lockPaymentMode(
  db: Db,
  session: ClientSession,
  now: Date,
): Promise<PaymentMode> {
  const settings = await db.collection<PaymentSettings>("rfq_payment_settings").findOneAndUpdate(
    { _id: settingsId },
    {
      $setOnInsert: { mode: "RAZORPAY", updated_at: now, updated_by: null },
      $inc: { version: 1 },
    },
    { session, upsert: true, returnDocument: "after" },
  );
  if (!settings) throw new Error("Unable to read payment mode");
  return checkedMode(settings.mode);
}

export function manualCheckoutResponse(intent: ManualCommission) {
  return {
    payment_method: "MANUAL_COMMISSION",
    booking_id: intent.booking_id.toHexString(),
    commission_amount_paise: intent.commission_paise,
    currency: "INR",
    status: intent.status === "PENDING" ? "AWAITING_COMMISSION" : "CONFIRMED",
  };
}

export async function listManualCommissions(db: Db, page: z.infer<typeof manualPageInput>) {
  const rows = await db
    .collection<ManualCommission>("rfq_manual_commissions")
    .find({
      ...(page.status ? { status: page.status } : {}),
      ...(page.cursor ? { _id: { $lt: new ObjectId(page.cursor) } } : {}),
    })
    .sort({ _id: -1 })
    .limit(page.limit + 1)
    .toArray();
  const items = rows.slice(0, page.limit);
  const vendors = await db
    .collection("vendors")
    .find({ _id: { $in: items.map((item) => item.caterer_id) } })
    .project<{ _id: ObjectId; kitchen_name?: string }>({ kitchen_name: 1 })
    .toArray();
  const names = new Map(
    vendors.map((vendor) => [vendor._id.toHexString(), vendor.kitchen_name ?? null]),
  );
  return {
    commissions: items.map((item) => ({
      booking_id: item.booking_id.toHexString(),
      rfq_id: item._id.toHexString(),
      quote_id: item.quote_id.toHexString(),
      caterer_id: item.caterer_id.toHexString(),
      caterer_name: names.get(item.caterer_id.toHexString()) ?? null,
      gross_amount: item.gross_amount,
      commission_amount_paise: item.commission_paise,
      status: item.status,
      created_at: item.created_at.toISOString(),
      verified_at: item.verified_at?.toISOString() ?? null,
      payment_reference: item.payment_reference,
    })),
    next_cursor: rows.length > page.limit ? (items.at(-1)?._id.toHexString() ?? null) : null,
  };
}

export async function verifyManualCommission(
  db: Db,
  bookingId: ObjectId,
  adminId: ObjectId,
  reference: string,
) {
  return db.client.withSession((session) =>
    session.withTransaction(async () => {
      const intents = db.collection<ManualCommission>("rfq_manual_commissions");
      const intent = await intents.findOne({ booking_id: bookingId }, { session });
      if (!intent) throw new RfqApiError(404, "Manual commission not found");
      if (intent.status === "VERIFIED") {
        if (intent.payment_reference !== reference)
          throw new RfqApiError(409, "Commission is already verified with a different reference");
        return manualCheckoutResponse(intent);
      }
      const quote = await db.collection<RfqQuote>("rfq_quotes").findOne(
        {
          _id: intent.quote_id,
          rfq_id: intent._id,
          caterer_id: intent.caterer_id,
          status: "ACCEPTED",
          total_amount: intent.gross_amount,
        },
        { session },
      );
      if (!quote) throw new RfqApiError(409, "Accepted quote no longer matches manual checkout");
      const lead = await db
        .collection<RfqLead>("rfq_leads")
        .findOneAndUpdate(
          { _id: intent._id, customer_id: intent.customer_id, status: "CATERER_SELECTED" },
          { $set: { status: "BOOKED" }, $inc: { quote_version: 1 } },
          { session, returnDocument: "after" },
        );
      if (!lead) throw new RfqApiError(409, "RFQ is not available for booking");
      const vendor = await db
        .collection("vendors")
        .findOne({ _id: intent.caterer_id }, { session });
      if (!vendor) throw new RfqApiError(409, "Caterer record is missing");
      const booking = newBooking({
        _id: bookingId,
        rfq_id: intent._id,
        quote_id: intent.quote_id,
        customer_id: intent.customer_id,
        caterer_id: intent.caterer_id,
        gross_amount: intent.gross_amount,
        payment_gateway_order_id: null,
        transfer_id: null,
        payment_method: "MANUAL_COMMISSION",
      });
      if (Math.round(booking.platform_commission_amount * 100) !== intent.commission_paise) {
        throw new RfqApiError(409, "Commission amount no longer matches the booking");
      }
      const now = new Date();
      const result = await intents.updateOne(
        { _id: intent._id, status: "PENDING" },
        {
          $set: {
            status: "VERIFIED",
            verified_at: now,
            verified_by: adminId,
            payment_reference: reference,
          },
        },
        { session },
      );
      if (!result.matchedCount) throw new RfqApiError(409, "Commission status changed");
      await db.collection("bookings").insertOne(booking, { session });
      const outbox = [
        ...(await catererNotifications(
          db,
          session,
          "BOOKING_CONFIRMED",
          intent._id,
          [{ vendor, quoteId: intent.quote_id }],
          now,
        )),
        ...(await customerNotifications(
          db,
          session,
          "BOOKING_CONFIRMED",
          intent._id,
          intent.quote_id,
          intent.caterer_id,
          intent.customer_id,
          now,
        )),
      ];
      if (outbox.length)
        await db.collection("rfq_notification_outbox").insertMany(outbox, { session });
      return manualCheckoutResponse({
        ...intent,
        status: "VERIFIED",
        verified_at: now,
        verified_by: adminId,
        payment_reference: reference,
      });
    }),
  );
}
