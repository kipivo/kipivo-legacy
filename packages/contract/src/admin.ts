import { accountId } from "@kipivo/account";
import { auditListInput, auditPage } from "@kipivo/admin/audit";
import {
  accountDetails,
  directoryListInput,
  directorySettings,
  revokedAccountSessions,
} from "@kipivo/admin/directory";
import { emailSettings, emailSettingsInput } from "@kipivo/email/settings";
import { z } from "zod";
import { account, accountRole } from "./accounts/schemas";
import { sessionRead, trustedWrite } from "./policies";
import { restRoute } from "./rest";

export const adminContract = {
  audit: {
    list: sessionRead
      .meta(
        ...restRoute({
          method: "GET",
          path: "/admin/audit",
          summary: "List administrator audit records",
          description: "Requires audit.read. Pass nextCursor with the same action filter.",
        }),
      )
      .input(auditListInput)
      .output(auditPage),
  },
  accounts: {
    list: sessionRead
      .meta(
        ...restRoute({
          method: "GET",
          path: "/admin/accounts",
          summary: "List accounts",
          description:
            "Filter by name, email, role, or email verification. Use nextCursor with the same filters.",
        }),
      )
      .input(directoryListInput)
      .output(z.object({ items: z.array(account), nextCursor: accountId.nullable() })),
    details: sessionRead
      .meta(
        ...restRoute({
          method: "GET",
          path: "/admin/accounts/{id}",
          summary: "Read account details",
        }),
      )
      .errors({ NOT_FOUND: { message: "Account not found." } })
      .input(z.object({ id: accountId }))
      .output(accountDetails),
    signInLink: {
      send: trustedWrite
        .meta(
          ...restRoute({
            method: "POST",
            path: "/admin/accounts/{id}/sign-in-link",
            summary: "Request a one-time login link for an existing account",
            description:
              "Requires accounts.sign_in_links.send. Uses the account's registered email and queues delivery.",
          }),
        )
        .errors({
          NOT_FOUND: { message: "Account not found." },
          TOO_MANY_REQUESTS: { message: "A sign-in link was recently requested for this account." },
        })
        .input(z.strictObject({ id: accountId }))
        .output(z.object({ accepted: z.literal(true) })),
    },
    sessions: {
      revoke: trustedWrite
        .meta(
          ...restRoute({
            method: "DELETE",
            path: "/admin/accounts/{id}/sessions",
            summary: "Revoke another account's active sessions",
            description: "Requires accounts.sessions.revoke and the trusted Web Origin.",
          }),
        )
        .errors({ NOT_FOUND: { message: "Account not found." } })
        .input(z.object({ id: accountId }))
        .output(revokedAccountSessions),
    },
    role: {
      update: trustedWrite
        .meta(
          ...restRoute({
            method: "PUT",
            path: "/admin/accounts/{id}/role",
            summary: "Set another account's role",
            description: "Requires the trusted Web Origin and forbids changing your own role.",
          }),
        )
        .errors({ NOT_FOUND: { message: "Account not found." } })
        .input(z.object({ id: accountId, role: accountRole }))
        .output(account),
    },
  },
  settings: {
    email: {
      get: sessionRead
        .meta(
          ...restRoute({
            method: "GET",
            path: "/admin/settings/email",
            summary: "Read redacted email delivery settings",
          }),
        )
        .output(emailSettings),
      update: trustedWrite
        .errors({
          BAD_REQUEST: { message: "An enabled sender requires an address and API key." },
        })
        .meta(
          ...restRoute({
            method: "PUT",
            path: "/admin/settings/email",
            summary: "Configure instance email delivery",
          }),
        )
        .input(emailSettingsInput)
        .output(emailSettings),
    },
    directory: {
      get: sessionRead
        .meta(
          ...restRoute({
            method: "GET",
            path: "/admin/settings/directory",
            summary: "Read instance directory settings",
          }),
        )
        .output(directorySettings),
      update: trustedWrite
        .meta(
          ...restRoute({
            method: "PUT",
            path: "/admin/settings/directory",
            summary: "Save instance directory settings",
          }),
        )
        .input(directorySettings)
        .output(directorySettings),
    },
  },
};
