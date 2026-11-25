import { createFileRoute } from "@tanstack/react-router";
import { proxyRuns } from "./-proxy.server";

export const Route = createFileRoute("/(http)/api/local/runs/")({
  server: {
    handlers: {
      GET: ({ request }) => proxyRuns(request),
      POST: ({ request }) => proxyRuns(request),
    },
  },
});
