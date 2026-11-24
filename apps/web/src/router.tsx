import { createBrowserHistory, createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import type { Locale } from "@kipivo/i18n/runtime";
import type { PolicyUrls } from "./env.server";
import { routeTree } from "./routeTree.gen";

function createWebHistory() {
  const history = createBrowserHistory();
  const { push, replace } = history;
  const crossesHomepage = (href: string) =>
    (window.location.pathname === "/") !== (new URL(href, window.location.href).pathname === "/");

  // An analytics script lives for the lifetime of its document.
  history.push = (href, state, options) => {
    if (crossesHomepage(href)) window.location.assign(href);
    else push(href, state, options);
  };
  history.replace = (href, state, options) => {
    if (crossesHomepage(href)) window.location.replace(href);
    else replace(href, state, options);
  };
  return history;
}

export function getRouter() {
  const startContext = getGlobalStartContext();
  const context = { policyLinks: startContext?.policyLinks ?? { terms: null, privacy: null } };
  return createRouter({
    routeTree,
    context,
    history: typeof window === "undefined" ? undefined : createWebHistory(),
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
