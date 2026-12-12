import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/manual-commissions")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("@/lib/rfq-http.server")).getManualCommissions(request),
    },
  },
});
