import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/(http)/-proxy.server";

export const Route = createFileRoute("/(http)/api/openapi.json")({
  server: {
    handlers: {
      GET: ({ request }) => proxyApi(request),
    },
  },
});
