import { createFileRoute } from "@tanstack/react-router";
import { proxyRuns } from "@/routes/api/local/runs/-proxy.server";

export const Route = createFileRoute("/api/local/runs/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => proxyRuns(request, params.id),
    },
  },
});
