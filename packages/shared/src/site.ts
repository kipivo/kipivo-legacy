const hostname = "kipivo.com";
const origin = `https://${hostname}`;
const sitemapPath = "/sitemap.xml";

export const site = {
  origin,
  aliasHost: `www.${hostname}`,
  sitemapPath,
  sitemapUrl: `${origin}${sitemapPath}`,
} as const;
