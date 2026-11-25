import { Hono } from "hono";
import { createHash, timingSafeEqual } from "node:crypto";
import type { MetricsEndpoint } from "../runtime/services";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function createMetricsRoutes({ token, render }: MetricsEndpoint) {
  const expected = digest(token);
  const routes = new Hono();

  routes.get("/metrics", async (context) => {
    context.header("Cache-Control", "no-store");
    context.header("X-Content-Type-Options", "nosniff");
    const authorization = context.req.header("Authorization");
    const credential = authorization?.match(/^Bearer +([^\s,]+)$/i)?.[1];
    if (!credential || !timingSafeEqual(digest(credential), expected)) {
      context.header("WWW-Authenticate", 'Bearer realm="metrics"');
      return context.text("Unauthorized", 401);
    }

    context.header("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    return context.body(await render());
  });

  return routes;
}
