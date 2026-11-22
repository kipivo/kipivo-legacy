import { setLocalePreference } from "@kipivo/i18n/preference";
import { Wordmark } from "@kipivo/ui";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/notebook/page";
import mdxComponents from "fumadocs-ui/mdx";
import { use } from "react";
import logo from "@assets/logo.svg?no-inline";
import { guidePath, guideUrl } from "../language";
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
  }),
  component: Guide,
});

function DocsPreferences() {
  const { language, slugs } = Route.useLoaderData();
  return (
    <div className="flex items-center gap-2">
      <LanguageSelect
        value={language}
        locale={language}
        allowAuto={false}
        onSelect={(next) => {
          if (next === "auto") return;
          setLocalePreference(next);
          window.location.assign(guideUrl(slugs, next) + window.location.search);
        }}
      />
      <ThemeSwitch locale={language} />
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
      containerProps={{ className: "[--fd-layout-width:84rem]" }}
      nav={{
        mode: "top",
        url: guideUrl([], language),
        title: <Wordmark logo={logo} name="Kipivo Docs" variant="framed" />,
      }}
      links={[
        { text: language === "en" ? "Back to Kipivo" : "返回 Kipivo", url: "/", active: "none" },
      ]}
      githubUrl="https://github.com/kipivo/kipivo"
      slots={{ themeSwitch: DocsPreferences }}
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
