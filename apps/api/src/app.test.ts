import { configureLogger } from "@kipivo/logger";
import { useLogger } from "@kipivo/logger/hono";
import { HTTPException } from "hono/http-exception";
import { expect, it, vi } from "vitest";
import { createApp } from "./app";

it("preserves an HTTP exception's response and fills in missing security headers", async () => {
  const app = createApp({
    authentication: {
      trustedOrigins: [],
      cookiePrefix: "kipivo",
      identify: () => {
        throw new Error("unexpected session read");
      },
      handle: async () => {
        throw new HTTPException(403, {
          res: new Response("Forbidden", {
            status: 403,
            headers: { "Referrer-Policy": "same-origin" },
          }),
        });
      },
    },
  });

  const response = await app.request("/api/auth/get-session", {
    headers: { "X-Request-Id": "auth-exception" },
  });

  expect(response.status).toBe(403);
  expect(await response.text()).toBe("Forbidden");
  expect(response.headers.get("X-Request-Id")).toBe("auth-exception");
  expect(response.headers.get("Referrer-Policy")).toBe("same-origin");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
});

it("keeps each app bound to its own readiness check", async () => {
  const first = createApp({ ready: async () => true });
  const second = createApp({ ready: async () => false });
  const responses = await Promise.all([first, second, first].map((app) => app.request("/readyz")));
  expect(responses.map(({ status }) => status)).toEqual([200, 503, 200]);
});

it("emits forked audit work separately from the request log", async () => {
  configureLogger("api");
  const app = createApp({});
  app.get("/fork-log", async (context) => {
    const parent = context.var.log;
    await parent.fork("background", () => {
      useLogger().audit({ action: "test.background", actor: { type: "system", id: "test" } });
    });
    return context.text("OK");
  });

  const output = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const response = await app.request("/fork-log");
    const requestId = response.headers.get("X-Request-Id");
    const events = output.mock.calls.map(([event]) => JSON.parse(event));

    expect(response.status).toBe(200);
    expect(requestId).toBeTruthy();
    expect(events).toMatchObject([
      {
        requestId: expect.any(String),
        _parentRequestId: requestId,
        operation: "background",
        audit: { action: "test.background" },
      },
      { requestId, status: 200 },
    ]);
    expect(events[0]).not.toHaveProperty("requestId", requestId);
    expect(events[1]).not.toHaveProperty("audit");
  } finally {
    output.mockRestore();
  }
});
