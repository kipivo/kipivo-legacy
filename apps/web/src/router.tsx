import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import type { Locale } from "@kipivo/i18n/runtime";
import type { PolicyUrls } from "./env.server";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const startContext = getGlobalStartContext();
  const context = { policyLinks: startContext?.policyLinks ?? { terms: null, privacy: null } };
  return createRouter({
    routeTree,
    context,
    scrollRestoration: true,
    ssr: { nonce: startContext?.nonce },
    dehydrate: () => context.policyLinks,
    hydrate: (policyLinks) => {
      context.policyLinks = policyLinks;
    },
  });
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    lang?: Locale;
    branded?: boolean;
    langSwitch?: boolean;
  }

  interface Register {
    router: ReturnType<typeof getRouter>;
    server: { requestContext: { nonce?: string; policyLinks?: PolicyUrls } };
  }
}
