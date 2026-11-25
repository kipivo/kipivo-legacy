import { createFileRoute } from "@tanstack/react-router";
import { proxyProcedures } from "@/server/api-proxy.server";

export const Route = createFileRoute("/rpc/$")({
  server: {
    handlers: {
      GET: ({ request }) => proxyProcedures(request),
      POST: ({ request }) => proxyProcedures(request),
    },
  },
});
