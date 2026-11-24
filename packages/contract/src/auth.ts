import { currentAccount } from "./accounts/schemas";
import { accountProfile } from "@kipivo/account";
import { exchangedAccessToken } from "@kipivo/account/api-keys";
import { oc } from "@orpc/contract";
import { z } from "zod";
import { restRoute } from "./rest";

const auth = oc.errors({
  BAD_REQUEST: {},
  UNAUTHORIZED: {},
  FORBIDDEN: {},
  NOT_FOUND: {},
  CONFLICT: {},
  UNPROCESSABLE_CONTENT: {},
  TOO_MANY_REQUESTS: {},
  SERVICE_UNAVAILABLE: {},
});

export const authContract = {
  token: {
    exchange: auth
      .meta(
        restRoute({
          method: "POST",
          path: "/auth/token",
          summary: "Exchange an API key for a short-lived token",
          spec: (operation) => ({ ...operation, security: [{ apiKeyAuthorization: [] }] }),
        }),
      )
      .output(exchangedAccessToken),
  },
  session: {
    get: auth.input(z.object({ includeAccount: z.boolean().optional() }).optional()).output(
      z
        .object({
          user: accountProfile.extend({
            emailVerified: z.boolean().optional(),
            twoFactorEnabled: z.boolean().optional(),
          }),
          session: z.object({ id: z.string(), expiresAt: z.string() }),
          account: currentAccount.optional(),
        })
        .nullable(),
    ),
  },
};
