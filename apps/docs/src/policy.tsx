import { baseLocale, isLocale } from "@kipivo/i18n/runtime";
import { PageTitle } from "@kipivo/ui/blocks/page";
import { notFound } from "@tanstack/react-router";
import { DocsBody } from "fumadocs-ui/layouts/spacious/page";
import mdxComponents from "fumadocs-ui/mdx";
import { use } from "react";
import { documents } from "./content";
import { loadGuide, type GuideData } from "./guide";

export function loadPolicy(slug: string, prefix: string | undefined) {
  if (prefix !== undefined && (!isLocale(prefix) || prefix === baseLocale)) throw notFound();
  return loadGuide({ language: prefix ?? baseLocale, slugs: [slug] });
}

export function PolicyArticle({ guide }: { guide: GuideData }) {
  const document = documents.getPage(guide.path);
  if (!document) throw notFound();
  const { body: Content } = use(document.load());
  return (
    <article>
      <PageTitle>{guide.title}</PageTitle>
      <p className="mt-3 text-muted-foreground">{guide.description}</p>
      <DocsBody className="mt-7">
        <Content components={mdxComponents} />
      </DocsBody>
    </article>
  );
}
