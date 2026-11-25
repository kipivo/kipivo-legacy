import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/api/-proxy.server";

const proxyMcp = ({ request }: { request: Request }) =>
  proxyApi(request, {
    unavailableMessage: "MCP server unavailable.",
    additionalRequestHeaders: ["authorization", "mcp-session-id", "mcp-protocol-version"],
  });

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: proxyMcp,
      POST: proxyMcp,
    },
  },
});
