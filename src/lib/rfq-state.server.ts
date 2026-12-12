import type { Db, ObjectId } from "mongodb";
import {
  BOOKING_PAYMENT_STATUSES, BOOKING_STATUSES, INVITATION_STATUSES, LEAD_STATUSES,
  QUOTE_STATUSES, SAMPLE_PAYMENT_STATUSES, SAMPLE_STATUSES,
} from "./rfq-schema";

type Transitions<T extends string> = { readonly [K in T]: readonly T[] };

export const RFQ_TRANSITIONS = {
  rfq_leads: { status: {
    OPEN: ["QUOTING_CLOSED", "EXPIRED", "CANCELLED"],
    QUOTING_CLOSED: ["CATERER_SELECTED", "EXPIRED", "CANCELLED"],
    CATERER_SELECTED: ["BOOKED", "EXPIRED", "CANCELLED"],
    BOOKED: [], EXPIRED: [], CANCELLED: [],
  } satisfies Transitions<(typeof LEAD_STATUSES)[number]> },
  rfq_invitations: { status: {
    PENDING: ["QUOTED", "DECLINED", "EXPIRED"], QUOTED: [], DECLINED: [], EXPIRED: [],
  } satisfies Transitions<(typeof INVITATION_STATUSES)[number]> },
  rfq_quotes: { status: {
    SUBMITTED: ["SHORTLISTED", "ACCEPTED", "REJECTED"],
    SHORTLISTED: ["ACCEPTED", "REJECTED"], ACCEPTED: [], REJECTED: [],
  } satisfies Transitions<(typeof QUOTE_STATUSES)[number]> },
  sample_plate_requests: {
    status: {
      REQUESTED: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["COMPLETED", "CANCELLED"],
      COMPLETED: [], CANCELLED: [],
    } satisfies Transitions<(typeof SAMPLE_STATUSES)[number]>,
    payment_status: { UNPAID: ["PAID"], PAID: [] } satisfies Transitions<(typeof SAMPLE_PAYMENT_STATUSES)[number]>,
  },
  bookings: {
    booking_status: {
      CONFIRMED: ["IN_PROGRESS", "DISPUTED", "CANCELLED"],
      IN_PROGRESS: ["COMPLETED", "DISPUTED", "CANCELLED"],
      COMPLETED: ["DISPUTED"], DISPUTED: ["COMPLETED", "CANCELLED"], CANCELLED: [],
    } satisfies Transitions<(typeof BOOKING_STATUSES)[number]>,
    payment_status: {
      PENDING: ["PAID"], PAID: ["PARTIALLY_REFUNDED", "REFUNDED"],
      PARTIALLY_REFUNDED: ["REFUNDED"], REFUNDED: [],
    } satisfies Transitions<(typeof BOOKING_PAYMENT_STATUSES)[number]>,
  },
} as const;

type CollectionName = keyof typeof RFQ_TRANSITIONS;
type TransitionRequest = {
  [C in CollectionName]: {
    [F in keyof (typeof RFQ_TRANSITIONS)[C]]: {
      collection: C;
      field: F;
      id: ObjectId;
      from: keyof (typeof RFQ_TRANSITIONS)[C][F] & string;
      to: keyof (typeof RFQ_TRANSITIONS)[C][F] & string;
    };
  }[keyof (typeof RFQ_TRANSITIONS)[C]];
}[CollectionName];

export async function transitionRfqStatus(db: Db, request: TransitionRequest): Promise<void> {
  const fields: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = RFQ_TRANSITIONS[request.collection];
  const allowed = fields[request.field]?.[request.from];
  if (!allowed?.includes(request.to)) throw new Error("Invalid status transition");
  const update = request.collection === "rfq_leads"
    ? { $set: { [request.field]: request.to }, $inc: { quote_version: 1 } }
    : { $set: { [request.field]: request.to } };
  const result = await db.collection(request.collection).updateOne(
    { _id: request.id, [request.field]: request.from },
    update,
  );
  if (!result.matchedCount) throw new Error("Record not found or status changed");
}
