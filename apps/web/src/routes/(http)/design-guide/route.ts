import { createFileRoute } from "@tanstack/react-router";

function redirectGuide({ request }: { request: Request }) {
  return new Response(null, {
    status: 308,
    headers: { Location: `/docs/design-guide${new URL(request.url).search}` },
  });
}

export const Route = createFileRoute("/(http)/design-guide")({
  server: { handlers: { GET: redirectGuide, HEAD: redirectGuide } },
});
