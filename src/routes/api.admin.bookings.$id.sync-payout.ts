import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/bookings/$id/sync-payout")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        (await import("@/lib/rfq-http.server")).postSyncPayout(request, params.id),
    },
  },
});
