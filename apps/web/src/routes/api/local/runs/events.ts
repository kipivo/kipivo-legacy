import { createFileRoute } from "@tanstack/react-router";
import { proxyRunEvents } from "@/server/local-runner.server";

export const Route = createFileRoute("/api/local/runs/events")({
  server: {
    handlers: { GET: ({ request }) => proxyRunEvents(request) },
  },
});
