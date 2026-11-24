import type { AuditAccess } from "@kipivo/core/access";
import type { EmailSettingsAccess, SettingsAccess } from "@kipivo/core/settings";
import type { ProcedureServices } from "../services";
import { readAccountResult } from "./errors";
import { createSignedIn } from "./builders";
import { recordProductEvent } from "./telemetry";

export function createAdminProcedures(
  accounts: ProcedureServices["accounts"] | undefined,
  settings: Pick<SettingsAccess, "directory" | "saveDirectory"> | undefined,
  email: EmailSettingsAccess | undefined,
  audit: AuditAccess | undefined,
) {
  const directoryAccounts = createSignedIn(accounts).admin.accounts;
  const directorySettings = createSignedIn(settings).admin.settings.directory;
  const emailSettings = createSignedIn(email).admin.settings.email;

  return {
    auditLogs: {
      list: createSignedIn(audit).admin.auditLogs.list.handler(
        async ({ context: { actorId, service }, input, errors }) =>
          readAccountResult(await service.list(actorId, input), errors),
      ),
    },
    accounts: {
      list: directoryAccounts.list.handler(
        async ({ context: { actorId, service }, input, errors }) =>
          readAccountResult(await service.list(actorId, input), errors),
      ),
      get: directoryAccounts.get.handler(
        async ({ context: { actorId, service }, input, errors }) => {
          const result = await service.details(actorId, input);
          if (result.status === "not_found") throw errors.NOT_FOUND();
          return readAccountResult(result, errors);
        },
      ),
      signInLinks: {
        create: directoryAccounts.signInLinks.create.handler(
          async ({ context: { actorId, service }, input, errors }) => {
            const result = await service.sendSignInLink(actorId, input);
            if (result.status === "not_found") throw errors.NOT_FOUND();
            if (result.status === "rate_limited") throw errors.TOO_MANY_REQUESTS();
            if (result.status === "unavailable") {
              throw errors.SERVICE_UNAVAILABLE({ message: "Email delivery is unavailable." });
            }
            return readAccountResult(result, errors);
          },
        ),
      },
      sessions: {
        revoke: directoryAccounts.sessions.revoke.handler(
          async ({ context: { actorId, service }, input, errors }) => {
            const result = await service.revokeSessions(actorId, input);
            if (result.status === "not_found") throw errors.NOT_FOUND();
            return readAccountResult(result, errors);
          },
        ),
      },
      role: {
        update: directoryAccounts.role.update.handler(
          async ({ context: { actorId, log, service }, input, errors }) => {
            const result = await service.changeRole(actorId, input);
            if (result.status === "not_found") throw errors.NOT_FOUND();
            const account = readAccountResult(result, errors);
            log?.set({ access: { actorId, targetId: input.id, role: input.role } });
            recordProductEvent(log, "account.role_set");
            return account;
          },
        ),
      },
    },
    settings: {
      email: {
        get: emailSettings.get.handler(async ({ context: { actorId, service }, errors }) =>
          readAccountResult(await service.get(actorId), errors),
        ),
        update: emailSettings.update.handler(
          async ({ context: { actorId, log, service }, input, errors }) => {
            const value = readAccountResult(await service.save(actorId, input), errors);
            if (!value) throw errors.BAD_REQUEST();
            recordProductEvent(log, "settings.email_saved");
            return value;
          },
        ),
      },
      directory: {
        get: directorySettings.get.handler(async ({ context: { actorId, service }, errors }) =>
          readAccountResult(await service.directory(actorId), errors),
        ),
        update: directorySettings.update.handler(
          async ({ context: { actorId, log, service }, input, errors }) => {
            const value = readAccountResult(await service.saveDirectory(actorId, input), errors);
            recordProductEvent(log, "settings.directory_saved");
            return value;
          },
        ),
      },
    },
  };
}
