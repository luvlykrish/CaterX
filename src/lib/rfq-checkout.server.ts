import { createHmac, timingSafeEqual } from "node:crypto";
import { MongoServerError, ObjectId, type Db } from "mongodb";
import { z } from "zod";
import { bookingSplit } from "./pricing";
import { RfqApiError, type RfqUser } from "./rfq-api.server";
import { newBooking, type Booking, type RfqLead, type RfqQuote } from "./rfq-models";
import { catererNotifications, customerNotifications } from "./rfq-notifications.server";
import {
  lockPaymentMode,
  manualCheckoutResponse,
  type ManualCommission,
} from "./rfq-manual-payment.server";

export const checkoutInput = z.object({ quote_id: z.string().regex(/^[0-9a-fA-F]{24}$/) }).strict();
export const linkedAccountInput = z
  .object({
    account_id: z
      .string()
      .regex(/^acc_[A-Za-z0-9]+$/)
      .max(64),
  })
  .strict();

interface CheckoutIntent {
  _id: ObjectId;
  quote_id: ObjectId;
  customer_id: ObjectId;
  caterer_id: ObjectId;
  booking_id: ObjectId;
  account_id: string;
  gross_paise: number;
  commission_paise: number;
  net_paise: number;
  hold_until: Date;
  receipt: string;
  state: "CREATING" | "READY";
  order_id: string | null;
  transfer_id: string | null;
  payment_id?: string;
  created_at: Date;
}

const gatewayOrder = z.object({
  id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  amount: z.number().int(),
  currency: z.literal("INR"),
  receipt: z.string(),
  transfers: z
    .array(
      z.object({
        id: z.string().regex(/^trf_[A-Za-z0-9]+$/),
        source: z.string(),
        recipient: z.string(),
        amount: z.number().int(),
        currency: z.literal("INR"),
        on_hold: z.union([z.literal(true), z.literal(1)]),
        on_hold_until: z.number().int(),
      }),
    )
    .length(1),
});

function gatewayCredentials() {
  const key = process.env["RAZORPAY_KEY_ID"]?.trim();
  const secret = process.env["RAZORPAY_KEY_SECRET"]?.trim();
  if (!key || !secret) throw new RfqApiError(503, "Payment gateway is not configured");
  return { key, secret };
}

export async function setLinkedAccount(db: Db, vendorId: ObjectId, account: string) {
  const result = await db
    .collection("vendors")
    .updateOne({ _id: vendorId, deleted_at: null }, { $set: { razorpay_account_id: account } });
  if (!result.matchedCount) throw new RfqApiError(404, "Caterer not found");
  return { id: vendorId.toHexString(), account_id: account };
}

function checkoutResponse(intent: CheckoutIntent, key: string) {
  if (intent.state !== "READY" || !intent.order_id) {
    throw new RfqApiError(
      409,
      "Checkout is being processed or requires administrator reconciliation",
    );
  }
  if (intent.hold_until <= new Date())
    throw new RfqApiError(409, "Event hold release time has passed");
  return {
    booking_id: intent.booking_id.toHexString(),
    order_id: intent.order_id,
    key_id: key,
    amount: intent.gross_paise,
    currency: "INR",
    hold_until: intent.hold_until.toISOString(),
  };
}

export async function checkout(db: Db, user: RfqUser, quoteId: ObjectId) {
  const intents = db.collection<CheckoutIntent>("rfq_checkout_intents");
  let reservation:
    | { method: "RAZORPAY"; intent: CheckoutIntent; created: boolean }
    | { method: "MANUAL"; intent: ManualCommission };
  try {
    reservation = await db.client.withSession((session) =>
      session.withTransaction(async () => {
        const now = new Date();
        const quote = await db
          .collection<RfqQuote>("rfq_quotes")
          .findOne({ _id: quoteId, status: "ACCEPTED" }, { session });
        if (!quote) throw new RfqApiError(404, "Accepted quote not found");
        const lead = await db
          .collection<RfqLead>("rfq_leads")
          .findOne(
            { _id: quote.rfq_id, customer_id: new ObjectId(user.id), status: "CATERER_SELECTED" },
            { session },
          );
        if (!lead) throw new RfqApiError(404, "Selected RFQ not found");
        const manual = await db
          .collection<ManualCommission>("rfq_manual_commissions")
          .findOne({ _id: lead._id }, { session });
        if (manual) {
          if (!manual.quote_id.equals(quoteId))
            throw new RfqApiError(409, "A different quote already has a checkout");
          return { method: "MANUAL" as const, intent: manual };
        }
        const prior = await intents.findOne({ _id: lead._id }, { session });
        if (prior) {
          if (!prior.quote_id.equals(quoteId))
            throw new RfqApiError(409, "A different quote already has a checkout");
          return { method: "RAZORPAY" as const, intent: prior, created: false };
        }
        if (
          await db
            .collection<Booking>("bookings")
            .findOne({ rfq_id: lead._id }, { session, projection: { _id: 1 } })
        ) {
          throw new RfqApiError(409, "A booking already exists for this RFQ");
        }
        if (quote.valid_until <= now) throw new RfqApiError(409, "Quote has expired");
        const mode = await lockPaymentMode(db, session, now);
        const vendor = await db.collection("vendors").findOne(
          {
            _id: quote.caterer_id,
            status: "approved",
            fssai_verification_status: "verified",
            deleted_at: null,
          },
          { session },
        );
        if (!vendor) throw new RfqApiError(409, "Caterer is no longer available");
        let split: ReturnType<typeof bookingSplit>;
        try {
          split = bookingSplit(quote.total_amount);
        } catch {
          throw new RfqApiError(409, "Invalid quote amount");
        }
        if (split.grossPaise === 0) throw new RfqApiError(409, "Invalid quote amount");
        const locked = await db
          .collection<RfqLead>("rfq_leads")
          .updateOne(
            { _id: lead._id, status: "CATERER_SELECTED" },
            { $inc: { quote_version: 1 } },
            { session },
          );
        if (!locked.matchedCount) throw new RfqApiError(409, "RFQ is no longer available");
        if (mode === "MANUAL") {
          if (lead.event_date.getTime() + (18 * 60 + 30) * 60 * 1000 <= now.getTime()) {
            throw new RfqApiError(409, "Event date has passed");
          }
          const created: ManualCommission = {
            _id: lead._id,
            quote_id: quoteId,
            booking_id: new ObjectId(),
            customer_id: lead.customer_id,
            caterer_id: quote.caterer_id,
            gross_amount: quote.total_amount,
            commission_paise: split.commissionPaise,
            status: "PENDING",
            created_at: now,
            verified_at: null,
            verified_by: null,
            payment_reference: null,
          };
          await db
            .collection<ManualCommission>("rfq_manual_commissions")
            .insertOne(created, { session });
          return { method: "MANUAL" as const, intent: created };
        }
        gatewayCredentials();
        const holdUntil = new Date(lead.event_date.getTime() - (5 * 60 + 30) * 60 * 1000);
        if (holdUntil <= now) throw new RfqApiError(409, "Event hold release time has passed");
        const account = vendor?.["razorpay_account_id"];
        if (typeof account !== "string" || !/^acc_[A-Za-z0-9]+$/.test(account)) {
          throw new RfqApiError(409, "Caterer has no linked payment account");
        }
        const booking = newBooking({
          _id: new ObjectId(),
          rfq_id: lead._id,
          quote_id: quoteId,
          customer_id: lead.customer_id,
          caterer_id: quote.caterer_id,
          gross_amount: quote.total_amount,
          payment_gateway_order_id: null,
          transfer_id: null,
        });
        const created: CheckoutIntent = {
          _id: lead._id,
          quote_id: quoteId,
          customer_id: lead.customer_id,
          caterer_id: quote.caterer_id,
          booking_id: booking._id,
          account_id: account,
          gross_paise: split.grossPaise,
          commission_paise: split.commissionPaise,
          net_paise: split.netPaise,
          hold_until: holdUntil,
          receipt: `rfq_${lead._id.toHexString()}`,
          state: "CREATING",
          order_id: null,
          transfer_id: null,
          created_at: now,
        };
        await intents.insertOne(created, { session });
        await db.collection<Booking>("bookings").insertOne(booking, { session });
        return { method: "RAZORPAY" as const, intent: created, created: true };
      }),
    );
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new RfqApiError(409, "Checkout is already being processed");
    }
    throw error;
  }
  if (reservation.method === "MANUAL") return manualCheckoutResponse(reservation.intent);
  const credentials = gatewayCredentials();
  if (!reservation.created) return checkoutResponse(reservation.intent, credentials.key);
  return createGatewayOrder(db, reservation.intent, credentials);
}

async function createGatewayOrder(
  db: Db,
  intent: CheckoutIntent,
  credentials: { key: string; secret: string },
) {
  if (intent.hold_until <= new Date())
    throw new RfqApiError(409, "Event hold release time has passed");
  const hold = Math.floor(intent.hold_until.getTime() / 1000);
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${credentials.key}:${credentials.secret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: intent.gross_paise,
      currency: "INR",
      receipt: intent.receipt,
      partial_payment: false,
      transfers: [
        {
          account: intent.account_id,
          amount: intent.net_paise,
          currency: "INR",
          on_hold: true,
          on_hold_until: hold,
        },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      `Razorpay order creation failed (${response.status}); reconciliation required for ${intent.receipt}`,
    );
  const parsed = gatewayOrder.safeParse(await response.json());
  if (!parsed.success)
    throw new Error(
      `Unexpected Razorpay order response; reconciliation required for ${intent.receipt}`,
    );
  const order = parsed.data;
  const transfer = order.transfers[0]!;
  if (
    order.amount !== intent.gross_paise ||
    order.receipt !== intent.receipt ||
    transfer.source !== order.id ||
    transfer.recipient !== intent.account_id ||
    transfer.amount !== intent.net_paise ||
    transfer.on_hold_until !== hold
  ) {
    throw new Error(`Razorpay order mismatch; reconciliation required for ${intent.receipt}`);
  }
  await db.client.withSession((session) =>
    session.withTransaction(async () => {
      const result = await db
        .collection<CheckoutIntent>("rfq_checkout_intents")
        .updateOne(
          { _id: intent._id, state: "CREATING" },
          { $set: { state: "READY", order_id: order.id, transfer_id: transfer.id } },
          { session },
        );
      if (!result.matchedCount) throw new Error("Checkout intent changed during order creation");
      const booking = await db
        .collection<Booking>("bookings")
        .updateOne(
          { _id: intent.booking_id, payment_status: "PENDING" },
          { $set: { payment_gateway_order_id: order.id, transfer_id: transfer.id } },
          { session },
        );
      if (!booking.matchedCount) throw new Error("Pending booking not found");
    }),
  );
  return checkoutResponse(
    { ...intent, state: "READY", order_id: order.id, transfer_id: transfer.id },
    credentials.key,
  );
}

const paymentEvent = z.object({
  event: z.enum(["order.paid", "payment.captured"]),
  payload: z.object({
    payment: z.object({
      entity: z.object({
        id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
        order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
        amount: z.number().int().positive(),
        currency: z.literal("INR"),
        status: z.literal("captured"),
      }),
    }),
  }),
});

export function verifyPaymentSignature(raw: Uint8Array, signature: string | null, secret: string) {
  if (!signature || !/^[0-9a-fA-F]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export async function processPaymentEvent(db: Db, input: unknown) {
  const header = z.object({ event: z.string() }).parse(input);
  if (header.event !== "order.paid" && header.event !== "payment.captured")
    return { ignored: true };
  const event = paymentEvent.parse(input);
  const payment = event.payload.payment.entity;
  return db.client.withSession((session) =>
    session.withTransaction(async () => {
      const intents = db.collection<CheckoutIntent>("rfq_checkout_intents");
      const intent = await intents.findOne(
        { order_id: payment.order_id, state: "READY" },
        { session },
      );
      if (!intent) throw new RfqApiError(503, "Payment order is not yet available; retry webhook");
      if (payment.amount !== intent.gross_paise)
        throw new RfqApiError(409, "Payment amount does not match order");
      const bookings = db.collection<Booking>("bookings");
      const booking = await bookings.findOne(
        { _id: intent.booking_id, payment_gateway_order_id: payment.order_id },
        { session },
      );
      if (!booking) throw new RfqApiError(409, "Booking does not match payment order");
      if (booking.payment_status === "PAID") {
        if (intent.payment_id !== payment.id)
          throw new RfqApiError(409, "Payment differs from recorded payment");
        return { received: true };
      }
      if (booking.payment_status !== "PENDING")
        throw new RfqApiError(409, "Booking is not pending payment");
      const lead = await db
        .collection<RfqLead>("rfq_leads")
        .findOneAndUpdate(
          { _id: intent._id, customer_id: intent.customer_id, status: "CATERER_SELECTED" },
          { $set: { status: "BOOKED" }, $inc: { quote_version: 1 } },
          { session, returnDocument: "after" },
        );
      if (!lead) throw new RfqApiError(409, "RFQ cannot be booked");
      await bookings.updateOne(
        { _id: booking._id, payment_status: "PENDING" },
        { $set: { payment_status: "PAID", booking_status: "CONFIRMED" } },
        { session },
      );
      await intents.updateOne(
        { _id: intent._id },
        { $set: { payment_id: payment.id } },
        { session },
      );
      const vendor = await db
        .collection("vendors")
        .findOne({ _id: intent.caterer_id }, { session });
      if (!vendor) throw new RfqApiError(409, "Caterer record is missing");
      const now = new Date();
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
      return { received: true };
    }),
  );
}
