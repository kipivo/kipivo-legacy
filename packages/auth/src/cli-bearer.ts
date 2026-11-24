import { createAuthMiddleware } from "better-auth/api";
import { serializeSignedCookie } from "better-call";

const cliBearerPaths = new Set(["/get-session", "/sign-out"]);
const bearerPrefix = "bearer ";

/**
 * Allows non-browser CLI clients that obtained a session token via Device
 * Authorization (`/api/auth/device/token`) to authenticate `/get-session` and
 * `/sign-out` with `Authorization: Bearer <session_token>`, without ever
 * exposing `set-auth-token` headers to browsers.
 */
export function cliBearerSession() {
  return {
    id: "kipivo-cli-bearer",
    hooks: {
      before: [
        {
          matcher(context: { path?: string; request?: Request; headers?: Headers }) {
            if (!context.path || !cliBearerPaths.has(context.path)) return false;
            const headers = context.request?.headers ?? context.headers;
            if (!headers) return false;
            if (headers.has("cookie") || headers.has("origin") || headers.has("sec-fetch-site"))
              return false;
            const auth = headers.get("authorization");
            return Boolean(
              auth && auth.slice(0, bearerPrefix.length).toLowerCase() === bearerPrefix,
            );
          },
          handler: createAuthMiddleware(async (ctx) => {
            const existing = ctx.request?.headers ?? ctx.headers;
            const authHeader = existing?.get("authorization");
            if (!existing || !authHeader) return;
            const token = authHeader.slice(bearerPrefix.length).trim();
            if (!token || token.includes(".") || /[\s;,]/.test(token)) return;

            const signed = decodeURIComponent(
              (await serializeSignedCookie("", token, ctx.context.secret)).replace(/^=/, ""),
            );
            const headers = new Headers(existing);
            headers.set("cookie", `${ctx.context.authCookies.sessionToken.name}=${signed}`);
            return { context: { headers } };
          }),
        },
      ],
    },
  };
}
