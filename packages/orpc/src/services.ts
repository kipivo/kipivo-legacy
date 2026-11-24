import type { ApiKeyService } from "@kipivo/auth/api-keys";
import type { AccessService, AuditAccess, CurrentAccountQuery } from "@kipivo/core/access";
import type { EmailSettingsAccess, SettingsAccess } from "@kipivo/core/settings";
import type { SetupService } from "@kipivo/core/setup";

export interface ProcedureServices {
  currentAccount: CurrentAccountQuery;
  apiKeys: ApiKeyService;
  accounts: Pick<
    AccessService,
    "list" | "details" | "revokeSessions" | "changeRole" | "sendSignInLink"
  >;
  audit: AuditAccess;
  settings: SettingsAccess;
  email: EmailSettingsAccess;
  setup: SetupService;
}
