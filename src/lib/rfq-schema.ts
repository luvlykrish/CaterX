export const LEAD_STATUSES = ["OPEN", "QUOTING_CLOSED", "CATERER_SELECTED", "BOOKED", "EXPIRED", "CANCELLED"] as const;
export const INVITATION_STATUSES = ["PENDING", "QUOTED", "DECLINED", "EXPIRED"] as const;
export const QUOTE_STATUSES = ["SUBMITTED", "SHORTLISTED", "ACCEPTED", "REJECTED"] as const;
export const SAMPLE_PAYMENT_STATUSES = ["UNPAID", "PAID"] as const;
export const SAMPLE_STATUSES = ["REQUESTED", "CONFIRMED", "COMPLETED", "CANCELLED"] as const;
export const BOOKING_PAYMENT_STATUSES = ["PENDING", "PAID", "PARTIALLY_REFUNDED", "REFUNDED"] as const;
export const BOOKING_STATUSES = ["CONFIRMED", "IN_PROGRESS", "COMPLETED", "DISPUTED", "CANCELLED"] as const;

const objectId = { bsonType: "objectId" };
const date = { bsonType: "date" };
const text = { bsonType: "string" };
const nullableText = { bsonType: ["string", "null"] };
const money = { bsonType: ["int", "long", "double"], minimum: 0, maximum: Number.MAX_SAFE_INTEGER, multipleOf: 1 };
const json = { bsonType: ["object", "array"] };
const status = (values: readonly string[]) => ({ bsonType: "string", enum: values });
const schema = (properties: Record<string, unknown>) => ({
  $jsonSchema: {
    bsonType: "object",
    required: Object.keys(properties),
    additionalProperties: false,
    properties: { _id: objectId, ...properties },
  },
});

export const RFQ_COLLECTION_VALIDATORS_V1 = {
  rfq_leads: schema({
    customer_id: objectId, event_date: date, event_type: text, city: text,
    guest_count: { ...money, minimum: 1 }, cuisine_preferences: json, budget_min: money, budget_max: money,
    notes: nullableText, status: status(LEAD_STATUSES), expires_at: date, created_at: date,
  }),
  rfq_invitations: schema({
    rfq_id: objectId, caterer_id: objectId, notified_at: { bsonType: ["date", "null"] },
    status: status(INVITATION_STATUSES),
  }),
  rfq_quotes: schema({
    rfq_id: objectId, caterer_id: objectId, price_per_plate: money, total_amount: money,
    menu_breakdown: json, valid_until: date, notes: nullableText, status: status(QUOTE_STATUSES), created_at: date,
  }),
  sample_plate_requests: schema({
    rfq_id: objectId, quote_id: objectId, customer_id: objectId, caterer_id: objectId,
    tasting_date: date, delivery_or_dine_in: text, tasting_fee: money,
    payment_status: status(SAMPLE_PAYMENT_STATUSES), status: status(SAMPLE_STATUSES),
  }),
  bookings: schema({
    rfq_id: objectId, quote_id: objectId, customer_id: objectId, caterer_id: objectId,
    gross_amount: money, commission_rate: { bsonType: ["int", "long", "double"], minimum: 0, maximum: 1 },
    platform_commission_amount: money, caterer_net_amount: money,
    payment_gateway_order_id: nullableText, transfer_id: nullableText,
    payment_status: status(BOOKING_PAYMENT_STATUSES), booking_status: status(BOOKING_STATUSES), created_at: date,
  }),
} as const;

const leadSchema = RFQ_COLLECTION_VALIDATORS_V1.rfq_leads.$jsonSchema;
export const RFQ_COLLECTION_VALIDATORS_V2 = {
  ...RFQ_COLLECTION_VALIDATORS_V1,
  rfq_leads: {
    $jsonSchema: {
      ...leadSchema,
      properties: { ...leadSchema.properties, quote_version: { bsonType: ["int", "long", "double"], minimum: 0, multipleOf: 1 } },
    },
  },
  rfq_notification_outbox: schema({
    event: status(["RFQ_INVITED", "QUOTE_SUBMITTED"]),
    channel: status(["EMAIL", "SMS", "IN_APP"]),
    status: status(["PENDING"]),
    rfq_id: objectId,
    quote_id: { bsonType: ["objectId", "null"] },
    caterer_id: objectId,
    recipient_user_id: { bsonType: ["objectId", "null"] },
    destination: nullableText,
    created_at: date,
  }),
} as const;

const outboxSchema = RFQ_COLLECTION_VALIDATORS_V2.rfq_notification_outbox.$jsonSchema;
export const RFQ_COLLECTION_VALIDATORS_V3 = {
  ...RFQ_COLLECTION_VALIDATORS_V2,
  rfq_notification_outbox: {
    $jsonSchema: {
      ...outboxSchema,
      properties: {
        ...outboxSchema.properties,
        event: status(["RFQ_INVITED", "QUOTE_SUBMITTED", "QUOTE_ACCEPTED", "QUOTE_REJECTED", "SAMPLE_REQUESTED", "SAMPLE_COMPLETED_BOOKING_PROMPT"]),
        sample_request_id: objectId,
      },
    },
  },
} as const;

const bookingSchema = RFQ_COLLECTION_VALIDATORS_V3.bookings.$jsonSchema;
export const RFQ_COLLECTION_VALIDATORS_V4 = {
  ...RFQ_COLLECTION_VALIDATORS_V3,
  bookings: {
    $jsonSchema: {
      ...bookingSchema,
      properties: {
        ...bookingSchema.properties,
        platform_commission_amount: { bsonType: ["int", "long", "double"], minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        caterer_net_amount: { bsonType: ["int", "long", "double"], minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      },
    },
  },
  rfq_notification_outbox: {
    $jsonSchema: {
      ...RFQ_COLLECTION_VALIDATORS_V3.rfq_notification_outbox.$jsonSchema,
      properties: {
        ...RFQ_COLLECTION_VALIDATORS_V3.rfq_notification_outbox.$jsonSchema.properties,
        event: status(["RFQ_INVITED", "QUOTE_SUBMITTED", "QUOTE_ACCEPTED", "QUOTE_REJECTED", "SAMPLE_REQUESTED", "SAMPLE_COMPLETED_BOOKING_PROMPT", "BOOKING_CONFIRMED"]),
      },
    },
  },
  rfq_checkout_intents: (() => {
    const intent = schema({
      quote_id: objectId, customer_id: objectId, caterer_id: objectId,
      booking_id: objectId, account_id: text, gross_paise: money, commission_paise: money, net_paise: money,
      hold_until: date, receipt: text, state: status(["CREATING", "READY"]),
      order_id: nullableText, transfer_id: nullableText, created_at: date,
    });
    return { $jsonSchema: { ...intent.$jsonSchema, properties: { ...intent.$jsonSchema.properties, payment_id: text } } };
  })(),
  rfq_payout_snapshots: schema({
    status: status(["UNKNOWN", "ON_HOLD", "PENDING", "SETTLED", "FAILED", "REVERSED"]),
    checked_at: date, amount_reversed_paise: money,
  }),
} as const;

export const RFQ_COLLECTION_VALIDATORS = {
  ...RFQ_COLLECTION_VALIDATORS_V4,
  bookings: {
    $jsonSchema: {
      ...RFQ_COLLECTION_VALIDATORS_V4.bookings.$jsonSchema,
      properties: {
        ...RFQ_COLLECTION_VALIDATORS_V4.bookings.$jsonSchema.properties,
        payment_method: status(["MANUAL_COMMISSION"]),
      },
    },
  },
  rfq_payment_settings: schema({
    mode: status(["RAZORPAY", "MANUAL"]),
    version: money,
    updated_at: date,
    updated_by: { bsonType: ["objectId", "null"] },
  }),
  rfq_manual_commissions: schema({
    quote_id: objectId, booking_id: objectId, customer_id: objectId, caterer_id: objectId,
    gross_amount: money, commission_paise: money,
    status: status(["PENDING", "VERIFIED"]), created_at: date,
    verified_at: { bsonType: ["date", "null"] }, verified_by: { bsonType: ["objectId", "null"] },
    payment_reference: nullableText,
  }),
} as const;
