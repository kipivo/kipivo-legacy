import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/(http)/-proxy.server";

export const Route = createFileRoute("/(http)/.well-known/oauth-authorization-server")({
  server: {
    handlers: {
      GET: ({ request }) => proxyApi(request),
    },
  },
});
