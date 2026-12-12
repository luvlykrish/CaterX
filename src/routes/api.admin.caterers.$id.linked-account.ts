import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/admin/caterers/$id/linked-account")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/lib/rfq-http.server")).patchLinkedAccount(request, params.id),
    },
  },
});
