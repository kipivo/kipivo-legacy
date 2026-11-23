import { createFileRoute } from "@tanstack/react-router";
import { asMarkdown, md } from "fumadocs-core/server";
import type { PropsWithChildren } from "react";
import { source } from "../../content";
import { guidePath } from "../../language";

const markdownComponents = {
  Cards: ({ children }: PropsWithChildren) => {
    asMarkdown();
    return children;
  },
  Card: async ({ title, href, children }: PropsWithChildren<{ title: string; href: string }>) => {
    asMarkdown();
    const description = (await md`${children}`).trim();
    return `- [${title}](${href}) — ${description}\n`;
  },
};

export const Route = createFileRoute("/{$}.md")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { language, slugs } = guidePath(params._splat);
        const page = source.getPage(slugs.at(-1) === "index" ? slugs.slice(0, -1) : slugs, {
          language,
          props: { components: markdownComponents },
        });
        if (!page) return new Response("Guide not found", { status: 404 });

        const markdown = await page.data.getText("processed");
        return new Response(`# ${page.data.title}\n\n${markdown.trim()}\n`, {
          headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Language": language },
        });
      },
    },
  },
});
