import settings from "@kipivo/i18n/settings" with { type: "json" };

export const docsBase = "/docs";
export const docsPort = 4321;

export function guideUrl(slugs: string[], language: string = settings.baseLocale) {
  return [docsBase, ...(language === settings.baseLocale ? [] : [language]), ...slugs].join("/");
}

export function stripDocsBase(pathname: string) {
  const lowerPathname = pathname.toLowerCase();
  if (lowerPathname === docsBase || lowerPathname.startsWith(`${docsBase}/`)) {
    return pathname.slice(docsBase.length) || "/";
  }
  return pathname;
}
