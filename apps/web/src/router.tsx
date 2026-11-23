import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import type { Locale } from "@kipivo/i18n/runtime";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const nonce = getGlobalStartContext()?.nonce;
  return createRouter({ routeTree, scrollRestoration: true, ssr: { nonce } });
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    lang?: Locale;
    branded?: boolean;
    langSwitch?: boolean;
  }

  interface Register {
    router: ReturnType<typeof getRouter>;
    server: { requestContext: { nonce?: string } };
  }
}
