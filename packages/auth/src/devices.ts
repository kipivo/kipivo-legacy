import { createDeviceRepository } from "@kipivo/db/devices";
import type { Database } from "@kipivo/db/factory";
import {
  createAuthEndpoint,
  createAuthMiddleware,
  freshSessionMiddleware,
  sensitiveSessionMiddleware,
} from "better-auth/api";
import { z } from "zod";

const revokeDevice = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("single"),
    currentSessionId: z.string().min(1),
    id: z.string().min(1),
  }),
  z.strictObject({ type: z.literal("other"), currentSessionId: z.string().min(1) }),
]);
const recentLogin = [sensitiveSessionMiddleware, freshSessionMiddleware];
const builtInRevocations = new Set([
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
]);

export function accountDevices(database: Database, trustedOrigins: readonly string[]) {
  const devices = createDeviceRepository(database);
  return {
    id: "kipivo-account-devices",
    hooks: {
      before: [
        {
          matcher: ({ path }: { path?: string }) => builtInRevocations.has(path ?? ""),
          handler: createAuthMiddleware({ use: recentLogin }, async (ctx) => ({
            context: { session: ctx.context.session },
          })),
        },
      ],
    },
    endpoints: {
      listAccountDevices: createAuthEndpoint(
        "/devices",
        { method: "GET", use: [sensitiveSessionMiddleware] },
        async (ctx) => {
          const { user, session } = ctx.context.session;
          return ctx.json(await devices.list(user.id, session.id));
        },
      ),
      revokeAccountDevices: createAuthEndpoint(
        "/devices/revoke",
        { method: "POST", body: revokeDevice, use: recentLogin },
        async (ctx) => {
          if (!trustedOrigins.includes(ctx.headers?.get("origin") ?? ""))
            throw ctx.error("FORBIDDEN");
          const { user, session } = ctx.context.session;
          if (ctx.body.currentSessionId !== session.id)
            throw ctx.error("CONFLICT", { message: "The signed-in session changed." });
          const targetId = ctx.body.type === "single" ? ctx.body.id : undefined;
          if (targetId === session.id)
            throw ctx.error("BAD_REQUEST", { message: "Use sign out to end the current session." });
          const targets = await devices.revocationTargets(user.id, session.id, targetId);
          if (targetId && targets.length === 0) throw ctx.error("NOT_FOUND");
          for (const { token } of targets) {
            await ctx.context.internalAdapter.deleteSession(token);
          }
          return ctx.json({ status: true });
        },
      ),
    },
  };
}
