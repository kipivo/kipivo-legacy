import { createFileRoute } from "@tanstack/react-router";
import { proxyProcedures } from "@/routes/(http)/-proxy.server";

export const Route = createFileRoute("/(http)/rpc/$")({
  server: {
    handlers: {
      GET: ({ request }) => proxyProcedures(request),
      POST: ({ request }) => proxyProcedures(request),
    },
  },
});
