import { createRootRouteWithContext } from "@tanstack/react-router";
import type { PolicyUrls } from "@/env";
import { NotFound } from "@/features/errors/not-found";
import { RootDocument } from "@/layouts/document";
import "@/styles/globals.css";

export const Route = createRootRouteWithContext<{ policyLinks: PolicyUrls }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
    ],
    // Dependencies can load schemas while the client entry is still evaluating.
    scripts: [{ children: "(globalThis.__zod_globalConfig ??= {}).jitless = true;" }],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
});
