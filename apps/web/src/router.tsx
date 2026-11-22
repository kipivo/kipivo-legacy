import { createRouter } from "@tanstack/react-router";
import type { Locale } from "@kipivo/i18n/runtime";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({ routeTree, scrollRestoration: true });
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    contentLanguage?: Locale;
    brandPanel?: boolean;
    languageSwitch?: boolean;
  }

  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
