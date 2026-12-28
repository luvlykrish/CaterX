import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  kitchens: vi.fn(),
  leads: vi.fn(),
  save: vi.fn(),
  myLeads: vi.fn(),
  error: vi.fn(),
  images: vi.fn(),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("@/hooks/use-session", () => ({
  SESSION_TOKEN_KEY: "caterx_session_token",
  useSessionUser: () => ({ user: { id: "owner", email: "owner@example.test" }, ready: true }),
}));
vi.mock("@/lib/mongo-data.functions", () => ({
  getMyKitchens: mocks.kitchens,
  getMyKitchenLeads: mocks.leads,
  saveKitchenPortfolio: mocks.save,
  getMyLeads: mocks.myLeads,
  saveKitchenRate: vi.fn(),
  submitKitchenBid: vi.fn(),
  decideBidApproval: vi.fn(),
}));
vi.mock("@/components/EstimateRateCards", () => ({ EstimateRateCards: () => null }));
vi.mock("@/lib/portfolio-images.functions", () => ({ getPortfolioImages: mocks.images }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: mocks.error } }));

import { Route as KitchenRoute } from "@/routes/_authenticated/kitchen";
import { Route as AccountRoute } from "@/routes/_authenticated/account";
import { PortfolioImages } from "@/components/PortfolioImages";

beforeEach(() => {
  mocks.images.mockResolvedValue({ images: [], nextPageToken: null });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});

function renderPage(Page: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

describe("portfolio sharing", () => {
  it("allows an approved caterer to save a Drive link", async () => {
    mocks.kitchens.mockResolvedValue([
      {
        id: "123",
        kitchen_name: "Kitchen",
        status: "approved",
        city: "Noida",
        capacity: 100,
        price_per_plate: 300,
      },
    ]);
    mocks.leads.mockResolvedValue([]);
    mocks.save.mockResolvedValue({ success: true });
    localStorage.setItem("caterx_session_token", "session");
    renderPage(KitchenRoute.options.component!);
    const input = await screen.findByLabelText("Google Drive portfolio link");
    expect(
      screen.getByText("Images must not contain any text; images with text will be rejected."),
    ).toBeInTheDocument();
    expect(screen.getByText("Save a portfolio link to receive new RFQs.")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "https://drive.google.com/drive/folders/123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save portfolio link" }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: {
          token: "session",
          id: "123",
          url: "https://drive.google.com/drive/folders/123",
        },
      }),
    );
  });

  it("shows the shared portfolio on the customer's bid", async () => {
    mocks.images.mockResolvedValue({
      images: [
        {
          id: "image",
          name: "Buffet photo",
          thumbnailUrl: "https://lh3.googleusercontent.com/photo",
        },
      ],
      nextPageToken: null,
    });
    mocks.myLeads.mockResolvedValue([
      {
        id: "lead",
        status: "broadcasted",
        event_type: "Lunch",
        diet: "Veg",
        meal_format: "Buffet",
        guests: 100,
        event_date: "2099-01-01",
        location: "Noida",
        price_min: null,
        price_max: null,
        bid_approval: {
          kitchen_name: "Kitchen",
          bid_per_plate: 300,
          bid_total: 30000,
          status: "pending_customer",
          portfolio_url: "https://drive.google.com/drive/folders/123",
        },
      },
    ]);
    renderPage(AccountRoute.options.component!);
    expect(await screen.findByRole("link", { name: "View caterer portfolio" })).toHaveAttribute(
      "href",
      "https://drive.google.com/drive/folders/123",
    );
    const image = await screen.findByRole("img", { name: "Buffet photo" });
    expect(image).toHaveAttribute("src", "https://lh3.googleusercontent.com/photo");
    expect(mocks.images).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "customer", id: "lead" }),
    });
    fireEvent.error(image);
    expect(screen.getByText("Preview unavailable: Buffet photo")).toBeInTheDocument();
  });

  it("explains when a link is not publicly accessible", async () => {
    mocks.kitchens.mockResolvedValue([
      {
        id: "123",
        kitchen_name: "Kitchen",
        status: "approved",
        city: "Noida",
        capacity: 100,
        price_per_plate: 300,
      },
    ]);
    mocks.leads.mockResolvedValue([]);
    mocks.save.mockResolvedValue({
      success: false,
      error: "Set General access to Anyone with the link.",
    });
    renderPage(KitchenRoute.options.component!);
    fireEvent.change(await screen.findByLabelText("Google Drive portfolio link"), {
      target: { value: "https://drive.google.com/drive/folders/123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save portfolio link" }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith("Set General access to Anyone with the link."),
    );
  });

  it("asks the owner to verify a link saved before checks were introduced", async () => {
    mocks.kitchens.mockResolvedValue([
      {
        id: "123",
        kitchen_name: "Kitchen",
        status: "approved",
        city: "Noida",
        capacity: 100,
        price_per_plate: 300,
        portfolio_url: "https://drive.google.com/drive/folders/123",
      },
    ]);
    mocks.leads.mockResolvedValue([]);
    renderPage(KitchenRoute.options.component!);
    expect(
      await screen.findByText(
        "This link has not been checked. Save it again to verify public access.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.images).toHaveBeenCalledWith({
        data: expect.objectContaining({ kind: "owner", id: "123" }),
      }),
    );
  });

  it("loads additional image pages without replacing earlier previews", async () => {
    mocks.images
      .mockResolvedValueOnce({
        images: [{ id: "a", name: "First", thumbnailUrl: "https://lh3.googleusercontent.com/a" }],
        nextPageToken: "next",
      })
      .mockResolvedValueOnce({
        images: [{ id: "b", name: "Second", thumbnailUrl: "https://lh3.googleusercontent.com/b" }],
        nextPageToken: null,
      });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PortfolioImages kind="owner" id="123" url="https://drive.google.com/drive/folders/123" />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("img", { name: "First" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Load more images" }));
    expect(await screen.findByRole("img", { name: "Second" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "First" })).toBeInTheDocument();
    expect(mocks.images).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ pageToken: "next" }),
    });
  });
});
