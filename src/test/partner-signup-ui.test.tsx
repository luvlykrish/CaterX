import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createVendor: vi.fn() }));
vi.mock("@/lib/mongo-data.functions", () => ({ createVendor: mocks.createVendor }));
vi.mock("@/hooks/use-session", () => ({
  useSessionUser: () => ({ user: { id: "owner", email: "owner@example.test" }, ready: true }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Route } from "@/routes/partners";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("caterer signup", () => {
  it("submits FSSAI details without asking for an evidence URL", async () => {
    localStorage.setItem("caterx_session_token", "session");
    mocks.createVendor.mockResolvedValue({ success: true });
    const Partners = Route.options.component!;
    render(<Partners />);

    const fill = (label: string, value: string) => {
      const input = screen.getByText(label).parentElement?.querySelector("input");
      expect(input).not.toBeNull();
      fireEvent.change(input!, { target: { value } });
    };
    fill("Caterer name", "Caterer");
    fill("City", "Noida");
    fill("FSSAI license number", "12345678901234");
    fill("Daily cooking capacity (plates)", "100");
    fill("Sample price per plate (₹)", "300");
    fill("Price per plate (₹)", "400");
    fill("Business name", "Caterer Business");
    fill("Address", "Noida Sector 1");
    fill("Category", "Catering");
    fill("Valid until", "2099-12-31");

    expect(screen.queryByText("Evidence URL")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply as partner" }));
    await waitFor(() => expect(mocks.createVendor).toHaveBeenCalledWith({
      data: expect.objectContaining({
        token: "session", owner_email: "owner@example.test", fssai: "12345678901234",
        fssai_business_name: "Caterer Business", fssai_valid_until: "2099-12-31",
      }),
    }));
    expect(mocks.createVendor.mock.calls[0]![0].data).not.toHaveProperty("fssai_evidence_url");
    expect(await screen.findByText("Application received")).toBeInTheDocument();
  });
});
