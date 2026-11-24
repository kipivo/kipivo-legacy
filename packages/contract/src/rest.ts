import { getOpenAPIMeta, openapi, type OpenAPIMeta } from "@orpc/openapi";

type RestRoute = OpenAPIMeta & {
  method: NonNullable<OpenAPIMeta["method"]>;
  path: NonNullable<OpenAPIMeta["path"]>;
};

export function restRoute(route: RestRoute) {
  return openapi(route);
}

export function isRestProcedure(procedure: Parameters<typeof getOpenAPIMeta>[0]) {
  const meta = getOpenAPIMeta(procedure);
  const hasMethod = Boolean(meta?.method);
  const hasPath = Boolean(meta?.path);
  if (hasMethod !== hasPath) {
    throw new Error("REST procedures must declare both method and path.");
  }
  return hasMethod;
}
