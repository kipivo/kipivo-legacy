import { createFileRoute } from "@tanstack/react-router";
import { proxyRuns } from "@/routes/(http)/api/local/runs/-proxy.server";

export const Route = createFileRoute("/(http)/api/local/runs/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) => proxyRuns(request, params.id),
    },
  },
});
