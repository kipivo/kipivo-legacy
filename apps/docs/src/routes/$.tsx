import { setLocalePreference } from "@kipivo/i18n/preference";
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
import { documents, source } from "../content";

export const Route = createFileRoute("/$")({
  loader: async ({ params }) => {
    const { language, slugs } = guidePath(params._splat);
    const page = source.getPage(slugs, language);
    if (!page) throw notFound();

    const document = documents.getPage(page.path);
    if (!document) throw notFound();
    await document.preload();

    const { title, description } = page.data;
    return { path: page.path, language, slugs, title, description };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.title} | Kipivo Docs` : "Kipivo Docs" },
      { name: "description", content: loaderData?.description },
    ],
    links: loaderData
      ? [
          {
            rel: "alternate",
            type: "text/markdown",
            href: guideMarkdownUrl(loaderData.slugs, loaderData.language),
          },
        ]
      : [],
  }),
  // Nitro follows the Markdown representation when it prerenders each guide.
  headers: ({ loaderData }) =>
    loaderData
      ? { "X-Nitro-Prerender": guideMarkdownUrl(loaderData.slugs, loaderData.language) }
      : undefined,
  component: Guide,
});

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
  const { path, language, title, description } = Route.useLoaderData();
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
      <DocsPage toc={toc}>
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
