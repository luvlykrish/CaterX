import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/sample-plates/$id/status")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/lib/rfq-http.server")).patchSamplePlate(request, params.id),
    },
  },
});
