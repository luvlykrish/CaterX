import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadModal } from "@/components/LeadModal";
import { MenuAdvisor } from "@/components/MenuAdvisor";

const mocks = vi.hoisted(() => ({ recommend: vi.fn(), createLead: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, ...props }: { children: React.ReactNode; to: string; search?: { returnTo: string } }) =>
    <a href={`${to}${search ? `?returnTo=${search.returnTo}` : ""}`} {...props}>{children}</a>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/menu-advisor.functions", () => ({ recommendMenu: mocks.recommend }));
vi.mock("@/lib/mongo-data.functions", () => ({ createLead: mocks.createLead }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

const quote = { guests: 100, eventType: "Corporate Lunch", diet: "Pure Veg", format: "Thali Box", setup: "food" } as const;
const estimate = { min: 300, max: 400, totalMin: 30000, totalMax: 40000, source: "standard" } as const;
const modalProps = {
  open: true, onOpenChange: vi.fn(), quote, est: estimate, city: "Noida", onCityChange: vi.fn(),
  eventDate: "2099-01-01", onEventDateChange: vi.fn(), menu: null, onRemoveMenu: vi.fn(),
};

describe("submission sign-in", () => {
  it("asks guests to sign in before submitting a proposal", () => {
    render(<LeadModal {...modalProps} signedIn={false} sessionReady sessionError={false} />);
    expect(screen.getByRole("link", { name: "Sign in or create account" })).toHaveAttribute("href", "/auth?returnTo=proposal");
    expect(screen.queryByRole("button", { name: "Get Instant Custom Proposal" })).not.toBeInTheDocument();
    expect(mocks.createLead).not.toHaveBeenCalled();
  });

  it("blocks guest menu requests and sends the session for signed-in requests", async () => {
    const { rerender } = render(<MenuAdvisor onApplyRecommendation={vi.fn()} signedIn={false} sessionReady sessionError={false} />);
    fireEvent.change(screen.getByLabelText("Describe your event"), { target: { value: "A festive lunch for our entire team." } });
    expect(screen.getByRole("link", { name: "Sign in or create account" })).toHaveAttribute("href", "/auth?returnTo=menu");
    expect(mocks.recommend).not.toHaveBeenCalled();
    localStorage.setItem("caterx_session_token", "verified-token");
    mocks.recommend.mockResolvedValue({ success: false, error: "Please try again" });
    rerender(<MenuAdvisor onApplyRecommendation={vi.fn()} signedIn sessionReady sessionError={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Create my menu" }));
    await waitFor(() => expect(mocks.recommend).toHaveBeenCalledWith({ data: expect.objectContaining({ token: "verified-token" }) }));
  });

  it("submits a signed-in customer's proposal with their session", async () => {
    localStorage.setItem("caterx_session_token", "verified-token");
    mocks.createLead.mockResolvedValue({ success: true, estimate });
    render(<LeadModal {...modalProps} signedIn sessionReady sessionError={false} />);
    const inputs = document.querySelectorAll("input");
    fireEvent.change(inputs[0]!, { target: { value: "Customer" } });
    fireEvent.change(inputs[2]!, { target: { value: "9999999999" } });
    fireEvent.change(inputs[5]!, { target: { value: "Sector 1" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Get Instant Custom Proposal" }));
    await waitFor(() => expect(mocks.createLead).toHaveBeenCalledWith({
      data: expect.objectContaining({ token: "verified-token", contact_name: "Customer", city: "Noida" }),
    }));
    expect(await screen.findByText("Your proposal is ready")).toBeInTheDocument();
  });

  it("does not offer submission while the session is being checked", () => {
    render(<LeadModal {...modalProps} signedIn={false} sessionReady={false} sessionError={false} />);
    expect(screen.getByText("Checking your sign-in...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Get Instant Custom Proposal" })).not.toBeInTheDocument();
  });
});
