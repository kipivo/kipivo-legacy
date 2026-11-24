import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/api-proxy.server";

export const Route = createFileRoute("/.well-known/openid-configuration")({
  server: {
    handlers: {
      GET: ({ request }) => proxyApi(request),
    },
  },
});
