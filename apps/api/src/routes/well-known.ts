import type { LoggerEnv } from "@kipivo/logger/hono";
import { Hono } from "hono";
import type { Authentication } from "../runtime/services";

export function createWellKnownRoutes(auth?: Authentication) {
  const routes = new Hono<LoggerEnv>();

  routes.get("/.well-known/oauth-authorization-server", async (context) => {
    if (!auth?.discovery) return context.json({ error: "Authentication unavailable." }, 503);
    return auth.discovery.authorizationServer(context.req.raw);
  });

  routes.get("/.well-known/openid-configuration", async (context) => {
    if (!auth?.discovery) return context.json({ error: "Authentication unavailable." }, 503);
    return auth.discovery.openIdConfiguration(context.req.raw);
  });

  routes.get("/.well-known/oauth-protected-resource", (context) => {
    if (!auth?.discovery) return context.json({ error: "Authentication unavailable." }, 503);
    return auth.discovery.protectedResource();
  });

  return routes;
}
