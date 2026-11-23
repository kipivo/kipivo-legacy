import { baseLocale, locales, type Locale } from "@kipivo/i18n/runtime";
import { site } from "@kipivo/shared/site";
import { notFound } from "@tanstack/react-router";
import { documents, getTranslatedGuide, source } from "./content";
import { guideMarkdownUrl, guideUrl } from "./language";

export async function loadGuide({ language, slugs }: { language: Locale; slugs: string[] }) {
  const page = source.getPage(slugs, language);
  if (!page) throw notFound();

  const document = documents.getPage(page.path);
  if (!document) throw notFound();
  await document.preload();

  const { title, description } = page.data;
  const variants = locales.flatMap((locale) => {
    const translated = getTranslatedGuide(slugs, locale);
    return translated ? [{ locale, href: new URL(translated.url, site.origin).href }] : [];
  });
  const canonical =
    variants.find((variant) => variant.locale === language)?.href ??
    new URL(guideUrl(slugs, baseLocale), site.origin).href;
  const overview = slugs.length > 0 ? source.getPage([], language) : undefined;
  const breadcrumb = overview ? { title: overview.data.title, url: overview.url } : undefined;

  return { path: page.path, language, slugs, title, description, canonical, variants, breadcrumb };
}

export type GuideData = Awaited<ReturnType<typeof loadGuide>>;

export function guideHead({ loaderData }: { loaderData?: GuideData }) {
  if (!loaderData) return { meta: [{ title: "Kipivo Docs" }] };
  const { title, description, slugs, language, canonical, variants, breadcrumb } = loaderData;
  return {
    meta: [{ title: `${title} | Kipivo Docs` }, { name: "description", content: description }],
    links: [
      { rel: "canonical", href: canonical },
      ...variants.map(({ locale, href }) => ({ rel: "alternate", hrefLang: locale, href })),
      { rel: "alternate", type: "text/markdown", href: guideMarkdownUrl(slugs, language) },
    ],
    scripts: breadcrumb
      ? [
          {
            type: "application/ld+json",
            children: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: breadcrumb.title,
                  item: new URL(breadcrumb.url, site.origin).href,
                },
                { "@type": "ListItem", position: 2, name: title, item: canonical },
              ],
            }).replaceAll("<", "\\u003c"),
          },
        ]
      : [],
  };
}

// Nitro follows the Markdown representation when it prerenders the HTML page.
export function guideHeaders({ loaderData }: { loaderData?: GuideData }) {
  return loaderData
    ? { "X-Nitro-Prerender": guideMarkdownUrl(loaderData.slugs, loaderData.language) }
    : undefined;
}
