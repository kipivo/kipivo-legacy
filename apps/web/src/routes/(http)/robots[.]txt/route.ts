import { site } from "@kipivo/shared/site";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(http)/robots.txt")({
  server: {
    handlers: {
      GET: () =>
        new Response(`User-agent: *\nDisallow:\nSitemap: ${site.sitemapUrl}\n`, {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
    },
  },
});
