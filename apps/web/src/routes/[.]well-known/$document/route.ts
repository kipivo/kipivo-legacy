import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/server/api-proxy.server";

const discoveryDocuments = new Set([
  "oauth-authorization-server",
  "oauth-protected-resource",
  "openid-configuration",
]);

export const Route = createFileRoute("/.well-known/$document")({
  params: {
    parse: (params) => (discoveryDocuments.has(params.document) ? params : false),
  },
  server: {
    handlers: {
      GET: ({ request }) => proxyApi(request),
    },
  },
});
