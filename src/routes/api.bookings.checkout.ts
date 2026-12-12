import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/bookings/checkout")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/rfq-http.server")).postCheckout(request),
    },
  },
});
