import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(http)/healthz")({
  server: {
    handlers: {
      GET: () => new Response("ok\n"),
    },
  },
});
