import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/rfqs")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/rfq-http.server")).postRfq(request),
    },
  },
});
