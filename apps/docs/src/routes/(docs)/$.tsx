import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/spacious/page";
import mdxComponents from "fumadocs-ui/mdx";
import { use, useCallback, type ComponentProps } from "react";
import { documents } from "../../content";
import { guideHead, guideHeaders, loadGuide } from "../../guide";
import { guidePath } from "../../language";
import { DocsLink } from "../../link";

export const Route = createFileRoute("/(docs)/$")({
  loader: ({ params }) => loadGuide(guidePath(params._splat)),
  head: guideHead,
  headers: guideHeaders,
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

function Guide() {
  const { path, title, description, breadcrumb } = Route.useLoaderData();
  const restoreFragment = useCallback((content: HTMLDivElement | null) => {
    if (!content || !window.location.hash) return;
    // Hydrating the lazy MDX can replace the Docs panel after the router scrolls to a fragment.
    const frame = requestAnimationFrame(() => {
      let fragment: string;
      try {
        fragment = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      const target = content.ownerDocument.getElementById(fragment);
      const panel = content.closest("article")?.parentElement;
      if (target && content.contains(target) && !window.scrollY && !panel?.scrollTop) {
        target.scrollIntoView({ behavior: "instant" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const document = documents.getPage(path);
  if (!document) throw notFound();
  const { body: Content, toc } = use(document.load());

  return (
    <DocsPage
      toc={toc}
      breadcrumb={{ enabled: Boolean(breadcrumb), includePage: true }}
      slots={{ breadcrumb: GuideBreadcrumb }}
    >
      <DocsTitle className="font-heading text-3xl font-[650] tracking-tight sm:text-4xl">
        {title}
      </DocsTitle>
      <DocsDescription>{description}</DocsDescription>
      <DocsBody ref={restoreFragment}>
        <Content components={mdxComponents} />
      </DocsBody>
    </DocsPage>
  );
}
