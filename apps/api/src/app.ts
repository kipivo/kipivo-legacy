import { honoLogger, type LoggerEnv } from "@kipivo/logger/hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { setResponseRequestId, setSecurityHeaders } from "./http/middleware";
import { createAuthRoutes } from "./routes/auth";
import { createFileContentRoutes } from "./routes/file-content";
import { createHealthRoutes } from "./routes/health";
import { createMcpRoutes } from "./routes/mcp";
import { createMetricsRoutes } from "./routes/metrics";
import { createProcedureRoutes } from "./routes/procedures";
import { createWellKnownRoutes } from "./routes/well-known";
import type { AppServices } from "./runtime/services";

export function createApp(services: AppServices = {}) {
  const app = new Hono<LoggerEnv>();
  // Scrapes use an operator credential and stay outside application request logging.
  if (services.metrics?.token) app.route("/", createMetricsRoutes(services.metrics));
  app.use(requestId({ limitLength: 128 }));
  app.use(honoLogger());
  app.use(setSecurityHeaders);
  app.use(setResponseRequestId);

  app.onError((context) => {
    const { error } = context;
    if (error instanceof HTTPException) return error.getResponse();
    return context.text("Internal Server Error", 500);
  });

  app.route("/", createHealthRoutes(services.ready));
  app.route("/", createWellKnownRoutes(services.authentication));
  app.route("/api/auth", createAuthRoutes(services.authentication, services.trustProxy));
  app.route("/api/v1/files", createFileContentRoutes(services));
  app.route("/mcp", createMcpRoutes(services));
  app.route("/", createProcedureRoutes(services));
  return app;
}
