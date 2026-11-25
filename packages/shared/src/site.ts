const origin = "https://kipivo.com";
const sitemapPath = "/sitemap.xml";

export const site = {
  origin,
  sitemapPath,
  sitemapUrl: `${origin}${sitemapPath}`,
} as const;

export function readStatusPageUrl(value: string | undefined) {
  const href = value?.trim();
  if (!href || !/^https?:\/\//i.test(href)) return undefined;

  try {
    const url = new URL(href);
    return url.username || url.password ? undefined : url.href;
  } catch {
    return undefined;
  }
}
