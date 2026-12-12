import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/quotes/$quoteId/select")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/lib/rfq-http.server")).postSelectQuote(request, params.quoteId),
    },
  },
});
