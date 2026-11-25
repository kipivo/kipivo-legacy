import { createFileRoute } from "@tanstack/react-router";
import { proxyApi } from "@/routes/(http)/-proxy.server";

const authHeaders = ["authorization", "user-agent"];
const githubWebhookHeaders = [
  ...authHeaders,
  "x-hub-signature-256",
  "x-github-event",
  "x-github-delivery",
];

const proxyAuth = ({ request }: { request: Request }) =>
  proxyApi(request, {
    unavailableMessage: "Authentication unavailable.",
    additionalRequestHeaders:
      request.method === "POST" && new URL(request.url).pathname === "/api/auth/webhooks/github"
        ? githubWebhookHeaders
        : authHeaders,
  });

export const Route = createFileRoute("/(http)/api/auth/$")({
  server: {
    handlers: {
      GET: proxyAuth,
      POST: proxyAuth,
    },
  },
});
