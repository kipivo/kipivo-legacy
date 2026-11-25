import { createFileRoute } from "@tanstack/react-router";
import { proxyProcedures } from "@/routes/(http)/-proxy.server";

export const Route = createFileRoute("/(http)/api/v1/$")({
  server: {
    handlers: {
      GET: ({ request }) => proxyProcedures(request),
      POST: ({ request }) => proxyProcedures(request),
      PUT: ({ request }) => proxyProcedures(request),
      DELETE: ({ request }) => proxyProcedures(request),
    },
  },
});
