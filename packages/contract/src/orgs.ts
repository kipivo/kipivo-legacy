import { accountId } from "@kipivo/account";
import { boardChange, boardRevision, personalBoard } from "@kipivo/account/board";
import { z } from "zod";
import { sessionRead, trustedWrite } from "./policies";
import { restRoute } from "./rest";

const path = "/orgs/{orgId}/board";
const notFound = { NOT_FOUND: { message: "Team board not found." } };
const orgId = accountId.refine((id) => !id.includes("\u0000"));

export const orgsContract = {
  board: {
    get: sessionRead
      .meta(restRoute({ method: "GET", path, summary: "Read an organization board" }))
      .errors(notFound)
      .input(z.strictObject({ orgId }))
      .output(personalBoard),
    watch: sessionRead
      .meta(
        restRoute({
          method: "GET",
          path: `${path}/watch`,
          summary: "Check for changes to an organization board",
        }),
      )
      .errors(notFound)
      .input(z.strictObject({ orgId, revision: boardRevision }))
      .output(boardChange),
    update: trustedWrite
      .meta(restRoute({ method: "PUT", path, summary: "Save a revision of an organization board" }))
      .errors({ ...notFound, CONFLICT: { message: "The board has a newer revision." } })
      .input(personalBoard.extend({ orgId }))
      .output(personalBoard),
  },
};
