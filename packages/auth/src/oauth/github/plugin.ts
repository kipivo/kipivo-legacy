import type { Database } from "@kipivo/db/factory";
import { createOAuthAuthorizationRepository } from "@kipivo/db/oauth-authorization";
import { z } from "@kipivo/env";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { readHmacSha256Payload } from "../webhook";
import { checkGitHubAuthorization, type GitHubCredentials } from "./authorization";

const revoked = z.object({
  action: z.literal("revoked"),
  sender: z.object({ id: z.int().positive() }),
});

export function githubAuthorization(
  database: Database,
  webhook?: GitHubCredentials & { secret: string },
) {
  const repository = createOAuthAuthorizationRepository(database, "github");
  return {
    id: "kipivo-github-authorization",
    endpoints: {
      githubAuthorizationStatus: createAuthEndpoint(
        "/github-authorization",
        { method: "GET", use: [sessionMiddleware] },
        async (ctx) =>
          ctx.json({
            needsReauthorization: webhook
              ? await repository.needsReauthorization(ctx.context.session.user.id)
              : false,
          }),
      ),
      ...(webhook && {
        githubWebhook: createAuthEndpoint(
          "/webhooks/github",
          {
            method: "POST",
            cloneRequest: true,
            disableBody: true,
            metadata: { scope: "server" },
          },
          async (ctx) => {
            const request = ctx.request;
            const signature = request?.headers.get("X-Hub-Signature-256");
            if (!request || !signature?.startsWith("sha256=")) throw new APIError("UNAUTHORIZED");

            const payload = await readHmacSha256Payload(
              request.body,
              signature.slice("sha256=".length),
              webhook.secret,
            );

            if (request.headers.get("X-GitHub-Event") !== "github_app_authorization")
              return new Response(null, { status: 204 });

            const delivery = z.uuid().safeParse(request.headers.get("X-GitHub-Delivery"));
            let body: unknown;
            try {
              body = JSON.parse(payload.toString("utf8"));
            } catch {
              throw new APIError("BAD_REQUEST");
            }
            const event = revoked.safeParse(body);
            if (!event.success || !delivery.success) throw new APIError("BAD_REQUEST");

            await repository
              .processRevocation(delivery.data, String(event.data.sender.id), (tokens) =>
                checkGitHubAuthorization(webhook, ctx.context.secretConfig, tokens),
              )
              .catch(() => {
                throw new APIError("SERVICE_UNAVAILABLE", {
                  message: "GitHub webhook processing failed.",
                });
              });
            return new Response(null, { status: 204 });
          },
        ),
      }),
    },
  };
}
