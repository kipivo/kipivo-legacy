const origin = "https://kipivo.com";
const sitemapPath = "/sitemap.xml";

export const site = {
  origin,
  sitemapPath,
  sitemapUrl: `${origin}${sitemapPath}`,
} as const;
