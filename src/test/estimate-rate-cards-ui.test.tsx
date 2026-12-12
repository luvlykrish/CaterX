import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EstimateRateCards } from "@/components/EstimateRateCards";

const mocks = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/mongo-data.functions", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/mongo-data.functions")>(),
  saveEstimateRateCard: mocks.save,
  deleteEstimateRateCard: mocks.remove,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});

describe("customer estimate rate cards", () => {
  it("submits a complete customer-price card including delivery and tax", async () => {
    mocks.save.mockResolvedValue({ success: true });
    const onSaved = vi.fn().mockResolvedValue(undefined);
    localStorage.setItem("caterx_session_token", "session");
    render(<EstimateRateCards vendorId="vendor" cards={[]} approved onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Maximum guests"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Customer price per plate (₹)"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Delivery charge per event (₹)"), { target: { value: "250" } });
    fireEvent.change(screen.getByLabelText("Event date from"), { target: { value: "2099-01-01" } });
    fireEvent.change(screen.getByLabelText("Event date until"), { target: { value: "2099-12-31" } });
    fireEvent.change(screen.getByLabelText("Included menu and services"), { target: { value: "Thali and delivery" } });
    fireEvent.click(screen.getByLabelText("Tax included in both plate and delivery prices"));
    fireEvent.change(screen.getByLabelText("Tax percentage on plate and delivery subtotal"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rate card" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ data: {
      token: "session", vendorId: "vendor", cardId: undefined, card: expect.objectContaining({
        pricePerPlate: 500, deliveryCharge: 250, taxIncluded: false, taxPercent: 5, maxGuests: 500,
      }),
    } }));
    expect(onSaved).toHaveBeenCalled();
  });

  it("disables rate-card edits until the caterer is approved", () => {
    render(<EstimateRateCards vendorId="vendor" cards={[]} approved={false} onSaved={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Add rate card" })).toBeDisabled();
    expect(screen.getByLabelText("Customer price per plate (₹)")).toBeDisabled();
  });
});
