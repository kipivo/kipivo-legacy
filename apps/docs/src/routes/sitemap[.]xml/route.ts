import { createFileRoute } from "@tanstack/react-router";
import { siteOrigin } from "../../../mount";
import { getTranslatedGuide, source } from "../../content";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: () => {
        const guides = source
          .getLanguages()
          .flatMap(({ language, pages }) =>
            pages
              .filter((page) => getTranslatedGuide(page.slugs, language))
              .map((page) => page.url),
          );
        const entries = ["/", ...guides].map((path) => {
          const loc = new URL(path, siteOrigin).href
            .replaceAll("&", "&amp;")
            .replaceAll("'", "&apos;");
          return `  <url><loc>${loc}</loc></url>`;
        });
        const xml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...entries,
          "</urlset>",
          "",
        ].join("\n");
        return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
      },
    },
  },
});
