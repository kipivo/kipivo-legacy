import { accountId } from "@kipivo/account";
import { apiKey, apiKeyId, apiKeyInput, createdApiKey } from "@kipivo/account/api-keys";
import { boardChange, boardRevision, personalBoard } from "@kipivo/account/board";
import { personalSettings } from "@kipivo/account/settings";
import { z } from "zod";
import { bearerRead, sessionRead, trustedWrite } from "../policies";
import { restRoute } from "../rest";
import { currentAccount } from "./schemas";

export const accountsContract = {
  board: {
    get: sessionRead
      .meta(
        restRoute({
          method: "GET",
          path: "/accounts/{id}/board",
          summary: "Read your personal board",
        }),
      )
      .input(z.strictObject({ id: accountId }))
      .output(personalBoard),
    watch: sessionRead
      .meta(
        restRoute({
          method: "GET",
          path: "/accounts/{id}/board/watch",
          summary: "Check for changes to your personal board",
        }),
      )
      .input(z.strictObject({ id: accountId, revision: boardRevision }))
      .output(boardChange),
    update: trustedWrite
      .meta(
        restRoute({
          method: "PUT",
          path: "/accounts/{id}/board",
          summary: "Save a revision of your personal board",
        }),
      )
      .errors({ CONFLICT: { message: "The board has a newer revision." } })
      .input(personalBoard.extend({ id: accountId }))
      .output(personalBoard),
  },
  me: {
    get: bearerRead
      .meta(
        restRoute({
          method: "GET",
          path: "/accounts/me",
          summary: "Get the signed-in account and its permissions",
        }),
      )
      .output(currentAccount),
    apiKeys: {
      list: sessionRead
        .meta(
          restRoute({
            method: "GET",
            path: "/accounts/me/api-keys",
            summary: "List your API keys",
          }),
        )
        .output(z.array(apiKey)),
      create: trustedWrite
        .meta(
          restRoute({
            method: "POST",
            path: "/accounts/me/api-keys",
            summary: "Create an API key",
          }),
        )
        .input(apiKeyInput)
        .output(createdApiKey),
      revoke: trustedWrite
        .meta(
          restRoute({
            method: "DELETE",
            path: "/accounts/me/api-keys/{id}",
            summary: "Revoke an API key",
          }),
        )
        .errors({ NOT_FOUND: { message: "API key not found." } })
        .input(apiKeyId)
        .output(z.object({ revoked: z.literal(true) })),
    },
    settings: {
      get: sessionRead
        .meta(
          restRoute({
            method: "GET",
            path: "/accounts/me/settings",
            summary: "Read your personal settings",
          }),
        )
        .output(personalSettings),
      update: trustedWrite
        .meta(
          restRoute({
            method: "PUT",
            path: "/accounts/me/settings",
            summary: "Save your personal settings",
          }),
        )
        .input(personalSettings)
        .output(personalSettings),
    },
  },
};
