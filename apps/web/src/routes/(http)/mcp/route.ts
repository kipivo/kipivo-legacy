import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/(http)/-proxy.server";

const proxyMcp = ({ request }: { request: Request }) =>
  proxyApi(request, {
    unavailableMessage: "MCP server unavailable.",
    additionalRequestHeaders: ["authorization", "mcp-session-id", "mcp-protocol-version"],
  });

export const Route = createFileRoute("/(http)/mcp")({
  server: {
    handlers: {
      GET: proxyMcp,
      POST: proxyMcp,
    },
  },
});
