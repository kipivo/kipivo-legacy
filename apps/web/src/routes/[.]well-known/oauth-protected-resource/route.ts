import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/api/-proxy.server";

export const Route = createFileRoute("/.well-known/oauth-protected-resource")({
  server: {
    handlers: {
      GET: ({ request }) => proxyApi(request),
    },
  },
});
