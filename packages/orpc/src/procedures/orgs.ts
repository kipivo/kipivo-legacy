import type { OrgBoardAccess, OrgBoardResult } from "@kipivo/core/board";
import { createSignedIn } from "./builders";

function readBoard<T>(
  result: OrgBoardResult<T>,
  errors: Record<"NOT_FOUND" | "FORBIDDEN", () => Error>,
): T {
  if (result.status === "ok") return result.value;
  throw result.status === "not_found" ? errors.NOT_FOUND() : errors.FORBIDDEN();
}

export function createOrgProcedures(service: OrgBoardAccess | undefined) {
  const board = createSignedIn(service).orgs.board;
  return {
    board: {
      get: board.get.handler(async ({ context, input, errors }) =>
        readBoard(await context.service.get(context.actorId, input.orgId), errors),
      ),
      watch: board.watch.handler(async ({ context, input, signal, errors }) =>
        readBoard(
          await context.service.watch(context.actorId, input.orgId, input.revision, signal),
          errors,
        ),
      ),
      update: board.update.handler(async ({ context, input, errors }) => {
        const { orgId, ...snapshot } = input;
        const result = await context.service.save(context.actorId, orgId, snapshot);
        if (result.status === "conflict") throw errors.CONFLICT();
        return readBoard(result, errors);
      }),
    },
  };
}
