import { baseLocale } from "@kipivo/i18n/runtime";
import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";
import { docsBase } from "../mount";
import { guideUrl, i18n } from "./language";

export const documents = defineDocs({
  dir: "content/docs",
  docs: {
    async: true,
    postprocess: { includeProcessedMarkdown: { output: "function", headingIds: false } },
  },
});

export const source = loader({
  i18n,
  url: guideUrl,
  baseUrl: docsBase,
  source: documents.toFumadocsSource(),
});

export function getTranslatedGuide(slugs: string[], language: string) {
  const page = source.getPage(slugs, language);
  // Fumadocs can serve the original file at an untranslated URL.
  if (language !== baseLocale && page?.path === source.getPage(slugs, baseLocale)?.path) return;
  return page;
}
