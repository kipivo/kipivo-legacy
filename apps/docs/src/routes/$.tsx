import { setLocalePreference } from "@kipivo/i18n/preference";
import { baseLocale, locales } from "@kipivo/i18n/runtime";
import { site } from "@kipivo/shared/site";
import { Wordmark } from "@kipivo/ui";
import { buttonVariants } from "@kipivo/ui/components/button";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { LinkItem } from "fumadocs-ui/layouts/shared";
import { DocsLayout, useSpaciousLayout } from "fumadocs-ui/layouts/spacious";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/spacious/page";
import mdxComponents from "fumadocs-ui/mdx";
import { use, type ComponentProps } from "react";
import logo from "@assets/logo.svg?no-inline";
import { guideMarkdownUrl, guidePath, guideUrl } from "../language";
import { documents, getTranslatedGuide, source } from "../content";
import { DocsLink } from "../link";

export const Route = createFileRoute("/$")({
  loader: async ({ params }) => {
    const { language, slugs } = guidePath(params._splat);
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

    return {
      path: page.path,
      language,
      slugs,
      title,
      description,
      canonical,
      variants,
      breadcrumb,
    };
  },
  head: ({ loaderData }) => {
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
  },
  // Nitro follows the Markdown representation when it prerenders each guide.
  headers: ({ loaderData }) =>
    loaderData
      ? { "X-Nitro-Prerender": guideMarkdownUrl(loaderData.slugs, loaderData.language) }
      : undefined,
  component: Guide,
});

function GuideBreadcrumb({ className }: ComponentProps<"nav">) {
  const { breadcrumb, language, title } = Route.useLoaderData();
  if (!breadcrumb) return null;

  return (
    <nav
      aria-label={language === "zh-CN" ? "面包屑导航" : "Breadcrumb"}
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-sm text-fd-muted-foreground",
        className,
      )}
    >
      <DocsLink href={breadcrumb.url} className="shrink-0 hover:text-fd-foreground">
        {breadcrumb.title}
      </DocsLink>
      <span aria-hidden="true">/</span>
      <span aria-current="page" className="truncate">
        {title}
      </span>
    </nav>
  );
}

function DocsPreferences() {
  const { language, slugs } = Route.useLoaderData();
  return (
    <div className="flex items-center gap-2">
      <LanguageSelect
        locale={language}
        onSelect={(next) => {
          setLocalePreference(next);
          window.location.assign(guideUrl(slugs, next) + window.location.search);
        }}
      />
      <ThemeSwitch locale={language} />
    </div>
  );
}

function DocsActions({ className, ...props }: ComponentProps<"div">) {
  const { menuItems } = useSpaciousLayout();
  return (
    <div {...props} className={cn("flex items-center gap-2", className)}>
      <DocsPreferences />
      {menuItems.map(
        (item) =>
          item.type === "icon" && (
            <LinkItem
              key={item.url}
              item={item}
              aria-label={item.label}
              className={buttonVariants({ variant: "ghost", size: "icon" })}
            >
              {item.icon}
            </LinkItem>
          ),
      )}
    </div>
  );
}

function Guide() {
  const { path, language, title, description, breadcrumb } = Route.useLoaderData();
  const document = documents.getPage(path);
  if (!document) throw notFound();
  const { body: Content, toc } = use(document.load());

  return (
    <DocsLayout
      tree={source.getPageTree(language)}
      nav={{
        url: "/",
        title: <Wordmark logo={logo} name="Kipivo" variant="framed" />,
      }}
      githubUrl="https://github.com/kipivo/kipivo"
      slots={{ actions: DocsActions, themeSwitch: DocsPreferences }}
    >
      <DocsPage
        toc={toc}
        breadcrumb={{ enabled: Boolean(breadcrumb), includePage: true }}
        slots={{ breadcrumb: GuideBreadcrumb }}
      >
        <DocsTitle className="font-heading text-3xl font-[650] tracking-tight sm:text-4xl">
          {title}
        </DocsTitle>
        <DocsDescription>{description}</DocsDescription>
        <DocsBody>
          <Content components={mdxComponents} />
        </DocsBody>
      </DocsPage>
    </DocsLayout>
  );
}
