import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/rfqs/$id/quotes")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/lib/rfq-http.server")).getRfqQuotes(request, params.id),
      POST: async ({ request, params }) => (await import("@/lib/rfq-http.server")).postRfqQuote(request, params.id),
    },
  },
});
