import { Link, useLocation, useRouter } from "@tanstack/react-router";
import type { ComponentProps } from "react";
import { docsBase, stripDocsBase } from "../mount";
import { guidePath } from "./language";

export function useGuideLocation() {
  const pathname = useLocation({ select: (location) => location.pathname });
  return guidePath(stripDocsBase(pathname));
}

export function DocsLink({
  href,
  prefetch,
  ...props
}: ComponentProps<"a"> & { prefetch?: boolean }) {
  const router = useRouter();
  const [pathAndSearch, hash] = href?.split("#", 2) ?? [];
  const [path, search] = pathAndSearch?.split("?", 2) ?? [];
  if (path !== docsBase && !path?.startsWith(`${docsBase}/`)) {
    return <a href={href} {...props} />;
  }

  // Fumadocs URLs include the mount path. TanStack Link adds it to route paths.
  return (
    <Link
      {...props}
      to={path.slice(docsBase.length) || "/"}
      search={search ? router.options.parseSearch(search) : undefined}
      hash={hash}
      activeOptions={{ exact: true, includeSearch: Boolean(search) }}
      preload={prefetch === false ? false : "intent"}
    />
  );
}
