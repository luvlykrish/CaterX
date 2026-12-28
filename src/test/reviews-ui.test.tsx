import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPublicReviews: vi.fn(), submitReview: vi.fn() }));
vi.mock("@/lib/reviews.functions", () => mocks);
vi.mock("@/hooks/use-session", () => ({
  SESSION_TOKEN_KEY: "caterx_session_token",
  useSessionUser: () => ({
    user: { id: "user", email: "user@example.test" },
    ready: true,
    sessionError: false,
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Route } from "@/routes/reviews";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});

describe("reviews page", () => {
  it("counts examples and approved reviews, and submits new feedback for approval", async () => {
    mocks.getPublicReviews.mockResolvedValue([
      { id: "1", name: "Customer", text: "A real review", rating: 4 },
    ]);
    mocks.submitReview.mockResolvedValue({ success: true });
    localStorage.setItem("caterx_session_token", "session");
    const Reviews = Route.options.component!;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Reviews />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("4 reviews shown, including 3 examples.")).toBeInTheDocument();
    expect(screen.getAllByText("Example review · not customer feedback")).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "New Customer" } });
    fireEvent.change(screen.getByLabelText("Your review"), {
      target: { value: "Our event went very well." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() =>
      expect(mocks.submitReview).toHaveBeenCalledWith({
        data: {
          token: "session",
          name: "New Customer",
          text: "Our event went very well.",
          rating: 5,
        },
      }),
    );
    expect(screen.getByText("4 reviews shown, including 3 examples.")).toBeInTheDocument();
  });
});
