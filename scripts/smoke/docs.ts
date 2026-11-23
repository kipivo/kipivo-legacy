import assert from "node:assert/strict";
import { site } from "@kipivo/shared/site";
import { extname, join } from "node:path";
import { ROOT } from "../internal/root";

const docsBase = "/docs";
const chineseLocale = "zh-CN";
const chineseSuffix = `.${chineseLocale}`;

export function readGuidePaths(directory = join(ROOT, "apps/docs/content/docs")) {
  // Use source filenames: the Fumadocs loader can return English content at a Chinese URL.
  const files = new Set([...new Bun.Glob("**/*.{md,mdx}").scanSync({ cwd: directory })].sort());
  const missing = [];
  const paths = new Map<string, "en" | "zh-CN">();
  for (const file of files) {
    const extension = extname(file);
    const stem = file.slice(0, -extension.length);
    const chinese = stem.endsWith(chineseSuffix);
    const guide = chinese ? stem.slice(0, -chineseSuffix.length) : stem;
    const counterpart = `${guide}${chinese ? "" : chineseSuffix}${extension}`;
    if (!files.has(counterpart)) missing.push(counterpart);

    const slugs = guide.split("/").filter((segment) => !/^\(.+\)$/.test(segment));
    if (slugs.at(-1) === "index") slugs.pop();
    const path = [docsBase, ...(chinese ? [chineseLocale] : []), ...slugs.map(encodeURI)].join("/");
    assert.ok(!paths.has(path), `Duplicate Docs guide path ${path} from ${file}`);
    paths.set(path, chinese ? chineseLocale : "en");
  }
  assert.ok(missing.length === 0, `Missing Docs source files:\n  ${missing.join("\n  ")}`);
  assert.ok(paths.has(docsBase), "Missing Docs home guide");
  return paths;
}

async function pageLinks(html: string) {
  const hrefs = new Set<string>();
  const ids = new Set<string>();
  const canonicals: string[] = [];
  const alternates = new Map<string, string>();
  await new HTMLRewriter()
    .on("a[href]", {
      element(element) {
        hrefs.add(element.getAttribute("href")!);
      },
    })
    .on("[id]", {
      element(element) {
        ids.add(element.getAttribute("id")!);
      },
    })
    .on('link[rel="canonical"][href]', {
      element(element) {
        canonicals.push(element.getAttribute("href")!);
      },
    })
    .on('link[rel="alternate"][hreflang][href]', {
      element(element) {
        alternates.set(element.getAttribute("hreflang")!, element.getAttribute("href")!);
      },
    })
    .transform(new Response(html))
    .text();
  return { hrefs, ids, canonicals, alternates };
}

export async function verifyDocs(origin: URL | string) {
  async function request(path: string, status = 200) {
    const response = await fetch(new URL(path, origin), {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, status, `GET ${path}`);
    return response;
  }

  const guides = readGuidePaths();
  const pages = new Map(
    await Promise.all(
      [...guides].map(async ([path, locale]) => {
        const html = await (await request(path)).text();
        assert.match(html, new RegExp(`<html\\b[^>]*lang="${locale}"`), `${path} page language`);
        return [path, { html, ...(await pageLinks(html)) }] as const;
      }),
    ),
  );

  const stylesheets = new Set<string>();
  for (const [path, { html, hrefs, canonicals, alternates }] of pages) {
    const overview = path === docsBase || path === `${docsBase}/${chineseLocale}`;
    const hasInlineCss = /<style\b[^>]*\bdata-tsr-inline-css/.test(html);
    const cssLinks = [...html.matchAll(/<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="([^"]+)"/g)];
    assert.equal(hasInlineCss, overview, `${path} inline route CSS`);
    assert.equal(cssLinks.length, overview ? 0 : 1, `${path} stylesheet links`);
    for (const [, href] of cssLinks) stylesheets.add(href!);

    const englishPath = path.replace(new RegExp(`^${docsBase}/${chineseLocale}(?=/|$)`), docsBase);
    const chinesePath = `${docsBase}/${chineseLocale}${englishPath.slice(docsBase.length)}`;
    assert.deepEqual(canonicals, [site.origin + path], `${path} canonical`);
    assert.deepEqual(
      alternates,
      new Map([
        ["en", site.origin + englishPath],
        [chineseLocale, site.origin + chinesePath],
      ]),
      `${path} reciprocal hreflang`,
    );
    const page = new URL(path, origin);
    for (const href of hrefs) {
      const target = new URL(href, page);
      if (target.origin !== page.origin) continue;
      if (target.pathname !== docsBase && !target.pathname.startsWith(`${docsBase}/`)) continue;

      const destination = pages.get(target.pathname);
      assert.ok(destination, `${path} links to missing guide ${href}`);
      assert.equal(
        guides.get(target.pathname),
        guides.get(path),
        `${path} links across languages to ${href}`,
      );
      if (target.hash) {
        assert.ok(
          destination.ids.has(decodeURIComponent(target.hash.slice(1))),
          `${path} links to missing anchor ${href}`,
        );
      }
    }
  }

  const [stylesheet] = stylesheets;
  assert.equal(stylesheets.size, 1, "Guides share one stylesheet");
  assert.ok(stylesheet);
  assert.match(stylesheet, /^\/docs\/assets\/[^/]+\.css$/);
  const css = await request(stylesheet);
  assert.match(css.headers.get("content-type") ?? "", /^text\/css\b/);
  assert.match(css.headers.get("cache-control") ?? "", /\bmax-age=31536000, immutable\b/);

  const home = pages.get("/docs")!.html;
  assert.match(home, /<h1\b[^>]*>Overview<\/h1>/);
  assert.match(home, /href="\/docs"/);
  assert.doesNotMatch(home, /href="\/docs\/"/);
  assert.match(pages.get("/docs/zh-CN")!.html, /<h1\b[^>]*>概览<\/h1>/);

  const inlineStyles = home.match(
    /<style\b[^>]*\bdata-tsr-inline-css[^>]*>([\s\S]*?)<\/style>/,
  )?.[1];
  const font = inlineStyles?.match(
    /url\(["']?(\/docs\/assets\/[^\s"')]*geist-latin-wght-normal[^\s"')]*\.woff2)/,
  )?.[1];
  assert.ok(font, "Inline styles reference the self-hosted font under /docs");
  assert.match((await request(font)).headers.get("content-type") ?? "", /^font\/woff2\b/);

  const quickstart = pages.get("/docs/quickstart")!.html;
  assert.match(quickstart, /<h1\b[^>]*>Quickstart<\/h1>/);
  const chinese = pages.get("/docs/zh-CN/quickstart")!.html;
  assert.match(chinese, /<h1\b[^>]*>快速开始<\/h1>/);
  assert.match(chinese, /href="\/docs\/zh-CN\/local-runner"/);
  const breadcrumb = chinese.match(
    /<script\b[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/,
  )?.[1];
  assert.ok(breadcrumb, "The Chinese guide includes breadcrumb markup");
  assert.deepEqual(JSON.parse(breadcrumb), {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "概览", item: `${site.origin}/docs/zh-CN` },
      {
        "@type": "ListItem",
        position: 2,
        name: "快速开始",
        item: `${site.origin}/docs/zh-CN/quickstart`,
      },
    ],
  });

  const sitemap = await request(`${docsBase}${site.sitemapPath}`);
  assert.match(sitemap.headers.get("content-type") ?? "", /^(?:application|text)\/xml\b/);
  const entries = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    entries.sort(),
    ["/", ...guides.keys()].map((path) => site.origin + path).sort(),
  );

  const searchIndex = await (await request("/docs/search.json")).json();
  assert.ok(searchIndex && typeof searchIndex === "object" && "type" in searchIndex);
  assert.equal(searchIndex.type, "advanced");
  assert.ok("i18n" in searchIndex && searchIndex.i18n === true);

  await Promise.all(
    [...guides].map(async ([path, locale]) => {
      const guideHome = path === docsBase || path === `${docsBase}/${chineseLocale}`;
      const markdownPath = guideHome ? `${path}/index.md` : `${path}.md`;
      const response = await request(markdownPath);
      assert.match(response.headers.get("content-type") ?? "", /^text\/markdown\b/, markdownPath);
      const markdown = await response.text();
      assert.match(markdown, /^# /, markdownPath);
      if (guideHome) {
        const title = locale === "en" ? "Overview" : "概览";
        assert.ok(markdown.startsWith(`# ${title}\n\n`), markdownPath);
        assert.ok(markdown.includes(`](${path}/quickstart)`), markdownPath);
        assert.doesNotMatch(markdown, /<Cards?\b/, markdownPath);
      }
    }),
  );

  await request("/docs/missing-guide", 404);
  await request("/docs/missing-guide.md", 404);
}

if (import.meta.main) {
  const origin = process.argv[2] ?? "http://127.0.0.1:4321";
  await verifyDocs(origin);
  console.log(
    `Verified bilingual guides, localized links, styles, search index, and missing pages at ${origin}`,
  );
}
