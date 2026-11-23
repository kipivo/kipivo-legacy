export const docsBase = "/docs";
export const docsPort = 4321;

export function stripDocsBase(pathname: string) {
  const lowerPathname = pathname.toLowerCase();
  if (lowerPathname === docsBase || lowerPathname.startsWith(`${docsBase}/`)) {
    return pathname.slice(docsBase.length) || "/";
  }
  return pathname;
}
