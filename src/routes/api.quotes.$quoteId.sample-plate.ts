import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/quotes/$quoteId/sample-plate")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/lib/rfq-http.server")).postSamplePlate(request, params.quoteId),
    },
  },
});
