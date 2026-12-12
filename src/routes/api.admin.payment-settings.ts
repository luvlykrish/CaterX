import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/payment-settings")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("@/lib/rfq-http.server")).getPaymentSettings(request),
      PATCH: async ({ request }) =>
        (await import("@/lib/rfq-http.server")).patchPaymentSettings(request),
    },
  },
});
