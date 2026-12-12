import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/webhooks/payment")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/rfq-http.server")).postPaymentWebhook(request),
    },
  },
});
