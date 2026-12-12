import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/bookings/$id/manual-commission")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        (await import("@/lib/rfq-http.server")).postManualCommission(request, params.id),
    },
  },
});
