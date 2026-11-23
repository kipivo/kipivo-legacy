import { createRouter } from "@tanstack/react-router";
import { docsBase, stripDocsBase } from "../mount";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    rewrite: {
      input: ({ url }) => {
        url.pathname = stripDocsBase(url.pathname);
        return url;
      },
      output: ({ url }) => {
        url.pathname = url.pathname === "/" ? docsBase : `${docsBase}${url.pathname}`;
        return url;
      },
    },
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
