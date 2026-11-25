const origin = "https://kipivo.com";
const hostname = new URL(origin).hostname;
const sitemapPath = "/sitemap.xml";
const hostedStatusPageUrl = "https://status.kipivo.com/";

export const site = {
  origin,
  sitemapPath,
  sitemapUrl: `${origin}${sitemapPath}`,
} as const;

export function resolveStatusPageUrl(value: string | undefined, requestHostname?: string) {
  return (
    readStatusPageUrl(value) ?? (requestHostname === hostname ? hostedStatusPageUrl : undefined)
  );
}

function readStatusPageUrl(value: string | undefined) {
  const href = value?.trim();
  if (!href || !/^https?:\/\//i.test(href)) return undefined;

  try {
    const url = new URL(href);
    return url.username || url.password ? undefined : url.href;
  } catch {
    return undefined;
  }
}
