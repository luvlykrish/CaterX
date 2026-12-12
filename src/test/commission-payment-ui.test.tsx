import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommissionLedger } from "@/components/CommissionLedger";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("admin manual payments", () => {
  it("switches payment mode and verifies the entered commission reference", async () => {
    localStorage.setItem("caterx_session_token", "session");
    let mode = "RAZORPAY";
    let verified = false;
    const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
      if (url === "/api/admin/payment-settings") {
        if (options?.method === "PATCH") mode = JSON.parse(String(options.body)).mode;
        return Response.json({ mode });
      }
      if (url.startsWith("/api/admin/manual-commissions")) {
        return Response.json({
          commissions: verified
            ? []
            : [
                {
                  booking_id: "booking1",
                  rfq_id: "rfq1",
                  caterer_id: "vendor1",
                  caterer_name: "Kitchen",
                  gross_amount: 105,
                  commission_amount_paise: 1050,
                  status: "PENDING",
                  payment_reference: null,
                },
              ],
          next_cursor: null,
        });
      }
      if (url === "/api/admin/bookings/booking1/manual-commission") {
        verified = true;
        return Response.json({ status: "CONFIRMED" });
      }
      if (url.startsWith("/api/admin/commissions")) {
        return Response.json({
          totals: {
            gmv: 0,
            platform_revenue: 0,
            processed_refunds: 0,
            pending_payouts: 0,
            unknown_payouts: 0,
            partial_refunds_requiring_reconciliation: 0,
          },
          bookings: [],
          next_cursor: null,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={client}>
        <CommissionLedger />
      </QueryClientProvider>,
    );
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Use manual" }));
      await screen.findByText("Current: Manual commission");
      fireEvent.change(await screen.findByLabelText("Commission reference for booking1"), {
        target: { value: "receipt-1" },
      });
      const verifyButton = screen.getByRole("button", { name: "Verify commission" });
      await waitFor(() => expect(verifyButton).toBeEnabled());
      fireEvent.click(verifyButton);
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/admin/bookings/booking1/manual-commission",
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({ reference: "receipt-1" }),
          }),
        ),
      );
      await screen.findByText("No manual commissions found.");
    } finally {
      view.unmount();
      client.clear();
    }
  });
});
