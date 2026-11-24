import type { ApiKeyService } from "@kipivo/auth/api-keys";
import type { CurrentAccountQuery } from "@kipivo/core/access";
import type { BoardService } from "@kipivo/core/board";
import type { SettingsAccess } from "@kipivo/core/settings";
import { createSignedIn } from "./builders";
import { readSessionIdentity } from "../session";
import { readAccountResult } from "./errors";
import { recordProductEvent } from "./telemetry";

export function createAccountProcedures(
  currentAccount: CurrentAccountQuery | undefined,
  settings: Pick<SettingsAccess, "personal" | "savePersonal"> | undefined,
  boardService: BoardService | undefined,
  apiKeysService: ApiKeyService | undefined,
) {
  const account = createSignedIn(currentAccount).accounts.me;
  const personal = createSignedIn(settings).accounts.me.settings;
  const board = createSignedIn(boardService).accounts.board;
  const apiKeys = createSignedIn(apiKeysService).accounts.me.apiKeys;

  return {
    board: {
      get: board.get.handler(async ({ context: { actorId, service }, input, errors }) =>
        readAccountResult(await service.get(actorId, input.id), errors),
      ),
      watch: board.watch.handler(async ({ context: { actorId, service }, input, signal, errors }) =>
        readAccountResult(await service.watch(actorId, input.id, input.revision, signal), errors),
      ),
      update: board.update.handler(async ({ context: { actorId, service }, input, errors }) => {
        const { id, ...revision } = input;
        const result = await service.save(actorId, id, revision);
        if (result.status === "conflict") throw errors.CONFLICT();
        return readAccountResult(result, errors);
      }),
    },
    me: {
      get: account.get.handler(async ({ context: { actorId, credential, service }, errors }) => {
        const current = readAccountResult(await service(actorId), errors);
        if (credential === "session") return current;
        return {
          ...current,
          permissions: current.permissions.filter((item) => item === "account.read"),
        };
      }),
      apiKeys: {
        list: apiKeys.list.handler(({ context: { actorId, service } }) => service.list(actorId)),
        create: apiKeys.create.handler(
          async ({ context: { actorId, identity, service }, input, errors }) => {
            const current = await readSessionIdentity(async () =>
              identity?.readSession({ bypassCookieCache: true }),
            );
            if (!current || current.user.id !== actorId) throw errors.UNAUTHORIZED();
            const key = await service.create(actorId, current.session.id, input);
            if (!key) throw errors.UNAUTHORIZED();
            return key;
          },
        ),
        revoke: apiKeys.revoke.handler(async ({ context: { actorId, service }, input, errors }) => {
          if (!(await service.revoke(actorId, input.id))) throw errors.NOT_FOUND();
          return { revoked: true };
        }),
      },
      settings: {
        get: personal.get.handler(({ context: { actorId, service } }) => service.personal(actorId)),
        update: personal.update.handler(async ({ context: { actorId, log, service }, input }) => {
          const value = await service.savePersonal(actorId, input);
          recordProductEvent(log, "settings.personal_saved");
          return value;
        }),
      },
    },
  };
}
