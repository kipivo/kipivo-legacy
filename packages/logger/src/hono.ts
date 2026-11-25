import type { AuditableLogger, ForkableLogger } from "evlog";
import {
  attachForkToLogger,
  createMiddlewareLogger,
  shouldDeferEmitForResponse,
} from "evlog/toolkit";
import { createLoggerStorage } from "evlog/toolkit/storage";
import { createMiddleware } from "hono/factory";
import type { RequestIdVariables } from "hono/request-id";

export type LoggerEnv = {
  Variables: RequestIdVariables & { log: ForkableLogger };
};

const { storage, useLogger } = createLoggerStorage("Kipivo Hono request", "kipivo:hono");
export { useLogger };

function hasFork(logger: AuditableLogger): logger is ForkableLogger {
  return typeof logger.fork === "function";
}

export function honoLogger() {
  return createMiddleware<LoggerEnv>(async (c, next) => {
    const options = {
      method: c.req.method,
      path: c.req.path,
      requestId: c.get("requestId"),
    };
    const { logger, finish, finishResponse, skipped } = createMiddlewareLogger(options);
    // Skipped requests already have evlog's no-op fork, which still runs the callback.
    const requestLogger =
      skipped && hasFork(logger) ? logger : attachForkToLogger(storage, logger, options);
    c.set("log", requestLogger);

    try {
      await storage.run(requestLogger, next);
    } catch (error) {
      logger.setLevel("error");
      await finish({ status: 500 });
      throw error;
    }

    if (skipped) return;

    const response = c.res;
    const { status } = response;
    if (status >= 500) logger.setLevel("error");
    else if (status >= 400) logger.setLevel("warn");

    if (shouldDeferEmitForResponse(response)) {
      c.res = await finishResponse(response);
    } else {
      await finish({ status });
    }
  });
}
