import { describe, expect, it } from "vitest";
import { ObjectId } from "mongodb";
import { newBooking } from "@/lib/rfq-models";
import { RFQ_TRANSITIONS } from "@/lib/rfq-state.server";

describe("RFQ models and transitions", () => {
  it("uses the shared pricing calculation for a 10% booking commission", () => {
    const id = new ObjectId();
    const booking = newBooking({
      _id: id, rfq_id: id, quote_id: id, customer_id: id, caterer_id: id,
      gross_amount: 105, payment_gateway_order_id: null, transfer_id: null,
    });
    expect(booking).toMatchObject({ commission_rate: 0.1, platform_commission_amount: 10.5, caterer_net_amount: 94.5 });
    expect(() => newBooking({ ...booking, gross_amount: 0.5 })).toThrow("Invalid booking amount");
  });

  it("defines the forward-only transitions and terminal states", () => {
    expect(RFQ_TRANSITIONS.rfq_leads.status.OPEN).toEqual(["QUOTING_CLOSED", "EXPIRED", "CANCELLED"]);
    expect(RFQ_TRANSITIONS.rfq_leads.status.BOOKED).toEqual([]);
    expect(RFQ_TRANSITIONS.rfq_invitations.status.DECLINED).toEqual([]);
    expect(RFQ_TRANSITIONS.rfq_quotes.status.SHORTLISTED).toEqual(["ACCEPTED", "REJECTED"]);
    expect(RFQ_TRANSITIONS.sample_plate_requests.payment_status.PAID).toEqual([]);
    expect(RFQ_TRANSITIONS.bookings.payment_status.PARTIALLY_REFUNDED).toEqual(["REFUNDED"]);
    expect(RFQ_TRANSITIONS.bookings.booking_status.COMPLETED).toContain("DISPUTED");
  });
});
