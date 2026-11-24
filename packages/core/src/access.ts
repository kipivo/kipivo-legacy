import type { AccountProfile } from "@kipivo/account";
import type { AuditListInput, AuditPage } from "@kipivo/admin/audit";
import type { AccountDetails, DirectoryListInput } from "@kipivo/admin/directory";
import { getPermissions, hasPermission, type AccountRole, type Permission } from "@kipivo/rbac";
import type { SettingsAccess } from "./settings";

type Account = AccountProfile & { role: AccountRole };

export interface AccountRepository {
  find(id: string): Promise<Account | undefined>;
  list(input: DirectoryListInput): Promise<{ items: Account[]; nextCursor: string | null }>;
  details(id: string): Promise<AccountDetails | undefined>;
  requestSignInLink(
    actorId: string,
    targetId: string,
  ): Promise<
    | { status: "ok"; email: string }
    | { status: "forbidden" }
    | { status: "not_found" }
    | { status: "rate_limited" }
  >;
  revokeSessions(
    actorId: string,
    targetId: string,
  ): Promise<
    | { status: "ok"; value: { revoked: number }; tokens?: readonly string[] }
    | { status: "forbidden" }
    | { status: "not_found" }
  >;
  /**
   * Re-read the actor and check `accounts.roles.update` in the same transaction as the update.
   * Prevent concurrent permission changes from invalidating that check before the update.
   * Return `forbidden` for a missing actor, insufficient permission, or a self-change before
   * checking target existence.
   */
  setRole(
    actorId: string,
    targetId: string,
    role: AccountRole,
  ): Promise<
    { status: "ok"; account: Account } | { status: "forbidden" } | { status: "not_found" }
  >;
}

export function createAccessService(
  accounts: AccountRepository,
  signInLinks: {
    enabled(): Promise<boolean>;
    send(email: string): Promise<boolean>;
    onSessionsRevoked?(userId: string, tokens: readonly string[]): Promise<void>;
  },
) {
  async function authorize(actorId: string, permission: Permission) {
    const account = await accounts.find(actorId);
    if (!account) return { status: "unauthorized" } as const;
    if (!hasPermission(account.role, permission)) return { status: "forbidden" } as const;
    return { status: "ok", account } as const;
  }

  return {
    async getMe(actorId: string) {
      const result = await authorize(actorId, "account.read");
      if (result.status !== "ok") return result;
      const { account } = result;
      return {
        status: "ok" as const,
        value: { ...account, permissions: [...getPermissions(account.role)] },
      };
    },
    async list(actorId: string, input: DirectoryListInput) {
      const result = await authorize(actorId, "accounts.read");
      if (result.status !== "ok") return result;
      return { status: "ok", value: await accounts.list(input) } as const;
    },
    async details(actorId: string, { id }: { id: string }) {
      const result = await authorize(actorId, "accounts.read");
      if (result.status !== "ok") return result;
      const details = await accounts.details(id);
      return details
        ? ({ status: "ok", value: details } as const)
        : ({ status: "not_found" } as const);
    },
    async revokeSessions(actorId: string, { id }: { id: string }) {
      const result = await authorize(actorId, "accounts.sessions.revoke");
      if (result.status !== "ok") return result;
      const revoked = await accounts.revokeSessions(actorId, id);
      if (revoked.status !== "ok") return revoked;
      if (revoked.value.revoked > 0) {
        await signInLinks.onSessionsRevoked?.(id, revoked.tokens ?? []);
      }
      return { status: "ok", value: revoked.value } as const;
    },
    async sendSignInLink(actorId: string, { id }: { id: string }) {
      const authorization = await authorize(actorId, "accounts.sign_in_links.send");
      if (authorization.status !== "ok") return authorization;
      if (!(await signInLinks.enabled())) return { status: "unavailable" } as const;

      const request = await accounts.requestSignInLink(actorId, id);
      if (request.status !== "ok") return request;
      const accepted = await signInLinks.send(request.email);
      return accepted
        ? ({ status: "ok", value: { accepted: true } } as const)
        : ({ status: "unavailable" } as const);
    },
    async changeRole(actorId: string, { id, role }: { id: string; role: AccountRole }) {
      const authorization = await authorize(actorId, "accounts.roles.update");
      if (authorization.status !== "ok") return authorization;
      const result = await accounts.setRole(actorId, id, role);
      if (result.status !== "ok") return result;
      return { status: "ok", value: result.account } as const;
    },
  };
}

export type AccessService = ReturnType<typeof createAccessService>;

export interface AuditAccess {
  list(
    actorId: string,
    input: AuditListInput,
  ): Promise<{ status: "ok"; value: AuditPage } | { status: "forbidden" }>;
}

export function createCurrentAccountQuery(
  accounts: Pick<AccessService, "getMe">,
  settings: Pick<SettingsAccess, "personal">,
) {
  return async (actorId: string) => {
    const result = await accounts.getMe(actorId);
    if (result.status !== "ok") return result;

    return {
      status: "ok",
      value: { ...result.value, settings: await settings.personal(actorId) },
    } as const;
  };
}

export type CurrentAccountQuery = ReturnType<typeof createCurrentAccountQuery>;
