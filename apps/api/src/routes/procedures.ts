import { sessionCookiePrefix } from "@kipivo/auth/env";
import type { RequestIdentity } from "@kipivo/auth/session";
import type { LoggerEnv } from "@kipivo/logger/hono";
import { createProcedureHandlers } from "@kipivo/orpc";
import { Hono } from "hono";
import { forwardAuthHeaders, isTrustedOrigin } from "../http/auth";
import { createSessionLimit } from "../http/session-limit";
import type { AppServices } from "../runtime/services";

export function createProcedureRoutes({
  authentication,
  procedures,
  rateLimit,
  trustProxy,
}: AppServices) {
  const { handlers, openApi } = createProcedureHandlers(
    authentication?.cookiePrefix ?? sessionCookiePrefix(),
    procedures,
  );
  const limitSessionRead = createSessionLimit(trustProxy, { bucket: "session", store: rateLimit });
  const limitApiAccess = createSessionLimit(trustProxy, { bucket: "api", store: rateLimit });
  const routes = new Hono<LoggerEnv>();

  function requestIdentity(request: Request, outgoing: Headers): RequestIdentity | undefined {
    if (!authentication) return;
    const identity = authentication.identify(request.headers, outgoing);
    let limited: Promise<void> | undefined;
    let session: ReturnType<RequestIdentity["readSession"]> | undefined;
    let authoritative: ReturnType<RequestIdentity["readSession"]> | undefined;
    const checkLimit = () => (limited ??= limitSessionRead(request, outgoing));
    return {
      getActorId: identity.getActorId,
      readSession: (options) =>
        options?.bypassCookieCache
          ? (authoritative ??= checkLimit().then(() => identity.readSession(options)))
          : (session ??= checkLimit().then(() => identity.readSession())),
    };
  }

  for (const [prefix, handler] of handlers) {
    routes.all(`${prefix}/*`, async (context) => {
      const request = context.req.raw;
      const outgoing = new Headers();
      const authorization = request.headers.get("authorization");
      const keys = procedures?.apiKeys;
      const result = await handler.handle(request, {
        prefix,
        context: {
          identity: requestIdentity(request, outgoing),
          programmatic:
            keys && authorization !== null
              ? {
                  exchange: () =>
                    limitApiAccess(request, outgoing).then(() => keys.exchange(authorization)),
                  getActorId: () =>
                    limitApiAccess(request, outgoing).then(() => keys.getActorId(authorization)),
                }
              : undefined,
          trustedOrigin: isTrustedOrigin(authentication?.trustedOrigins, request.headers),
          requestId: context.var.requestId,
          log: context.var.log,
        },
      });
      context.header("Cache-Control", "no-store");
      if (!result.matched) return context.notFound();
      forwardAuthHeaders(outgoing, result.response.headers);
      return context.newResponse(result.response.body, result.response);
    });
  }

  routes.get("/api/openapi.json", async (context) => context.json(await openApi()));
  return routes;
}
