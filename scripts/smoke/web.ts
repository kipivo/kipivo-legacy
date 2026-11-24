import assert from "node:assert/strict";
import { site } from "@kipivo/shared/site";
import { verifyDocs } from "./docs";

const base = new URL(process.argv[2] ?? "http://localhost:3000");

async function get(path: string, headers?: RequestInit["headers"]) {
  const url = new URL(path, base);
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200, `GET ${url}`);
  return response;
}

assert.equal(await (await get("/healthz")).text(), "ok\n");

const home = await get("/");
const html = await home.text();
assert.match(html, /<h1\b[^>]*>From spark to done\.<\/h1>/);
assert.match(html, /<title>Kipivo — From spark to done\.<\/title>/);
assert.ok(html.includes(`<link rel="canonical" href="${site.origin}/"`));
const chineseHome = await get("/", { "Accept-Language": "zh-CN" });
assert.match(await chineseHome.text(), /<title>Kipivo — 从灵感到完成。<\/title>/);

const stylesheet = html.match(/<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="([^"]+)"/)?.[1];
const inlineStyles = html.match(/<style\b[^>]*\bdata-tsr-inline-css[^>]*>([\s\S]*?)<\/style>/)?.[1];
const logo = html.match(/<img\b[^>]*\bsrc="([^"]+)"/)?.[1];
assert.ok(inlineStyles || stylesheet, "The SSR page includes styles");
assert.ok(logo, "The SSR page includes the logo");

if (stylesheet) {
  const styles = await get(stylesheet.replaceAll("&amp;", "&"), { accept: "text/css" });
  assert.match(styles.headers.get("content-type") ?? "", /^text\/css\b/);
}

const image = await get(logo.replaceAll("&amp;", "&"));
assert.match(image.headers.get("content-type") ?? "", /^image\/svg\+xml\b/);

if (process.argv.includes("--production")) {
  assert.match(
    home.headers.get("cache-control") ?? "",
    /\bno-store\b/,
    "Installation redirects must not be publicly cached",
  );
  const policy = home.headers.get("content-security-policy") ?? "";
  const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, "Production Web enforces a nonce-based CSP");
  assert.ok(html.includes(`nonce="${nonce}"`), "SSR scripts use the response nonce");
  const website = html.match(
    /<script type="application\/ld\+json" nonce="([^"]+)"[^>]*>(.*?)<\/script>/,
  );
  assert.ok(website, "The homepage includes WebSite markup");
  assert.equal(website[1], nonce);
  assert.deepEqual(JSON.parse(website[2]!), {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Kipivo",
    url: `${site.origin}/`,
  });
  assert.match(policy, /\bframe-ancestors 'none'/);

  assert.ok(inlineStyles, "Production SSR inlines route CSS");
  assert.equal(stylesheet, undefined, "Production SSR has no render-blocking stylesheet link");
  const font = inlineStyles.match(
    /url\(["']?([^\s"')]*geist-latin-wght-normal[^\s"')]*\.woff2)/,
  )?.[1];
  assert.ok(font, "Inline styles reference the self-hosted Latin font");
  const fontResponse = await get(font);
  assert.match(fontResponse.headers.get("content-type") ?? "", /^font\/woff2\b/);

  const legacyGuide = new URL("/design-guide?ref=bookmark&source=docs", base);
  const localeHeaders = { "Accept-Language": "zh-CN", Cookie: "locale=zh-CN" };
  const redirect = await fetch(legacyGuide, {
    headers: localeHeaders,
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(redirect.status, 308, `GET ${legacyGuide.pathname}`);
  const location = redirect.headers.get("location");
  assert.ok(location, "The legacy design guide has a Location header");
  assert.equal(
    new URL(location, base).href,
    new URL(`/docs/design-guide${legacyGuide.search}`, base).href,
  );
  const legacyHead = await fetch(legacyGuide, {
    method: "HEAD",
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(legacyHead.status, 308, `HEAD ${legacyGuide.pathname}`);
  assert.equal(legacyHead.headers.get("location"), location);
  const englishGuide = await get(location, localeHeaders);
  assert.match(await englishGuide.text(), /<html\b[^>]*lang="en"/);

  await verifyDocs(base);
  const robots = await get("/robots.txt");
  assert.match(robots.headers.get("content-type") ?? "", /^text\/plain\b/);
  assert.ok((await robots.text()).split("\n").includes(`Sitemap: ${site.sitemapUrl}`));
  const sitemap = await get(site.sitemapPath);
  assert.match(sitemap.headers.get("content-type") ?? "", /^(?:application|text)\/xml\b/);
  assert.equal(await sitemap.text(), await (await get(`/docs${site.sitemapPath}`)).text());
  const llms = await get("/llms.txt");
  assert.match(llms.headers.get("content-type") ?? "", /^text\/plain\b/);
  const index = await llms.text();
  assert.match(index, /^# Kipivo\n/);
  for (const path of ["/docs/index.md", "/docs/zh-CN/index.md", "/api/openapi.json"]) {
    assert.ok(index.includes(`](${path})`), `llms.txt links to ${path}`);
  }

  for (const path of [
    "/runs",
    "/api/local/runs",
    "/api/local/runs/00000000-0000-4000-8000-000000000000",
  ]) {
    assert.equal(
      (await fetch(new URL(path, base), { signal: AbortSignal.timeout(5000) })).status,
      404,
      path,
    );
  }
  assert.equal(
    (
      await fetch(new URL("/api/local/runs", base), {
        method: "POST",
        headers: { Origin: base.origin, "Content-Type": "application/json" },
        body: '{"kind":"check"}',
        signal: AbortSignal.timeout(5000),
      })
    ).status,
    404,
  );
}

console.log(`Verified health, SSR, styles, and logo at ${base.origin}`);
