import type { AccountProfile } from "@kipivo/account";
import { fileStorageKey } from "@kipivo/account/files";
import { signInLinkRequested } from "@kipivo/admin/audit";
import type { AccountDetails, DirectoryListInput } from "@kipivo/admin/directory";
import {
  canAssignAccountRole,
  canRevokeAccountSessions,
  getPermissions,
  type AccountRole,
} from "@kipivo/rbac";
import { and, asc, count, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { recordAdminAudit } from "./audit";
import { directoryConfig } from "./config";
import { account, adminAuditLog, pendingFileDeletion, personalFile, session, user } from "./schema";

type StoredAccount = AccountProfile & { role: AccountRole };

const accountFields = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
};

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function lockAccounts(tx: Tx, actorId: string, targetId: string) {
  const accounts = await tx
    .select(accountFields)
    .from(user)
    .where(inArray(user.id, [actorId, targetId]))
    .orderBy(asc(user.id))
    .for("update");
  const actor = accounts.find(({ id }) => id === actorId);
  return {
    actor: actor && { id: actor.id, permissions: getPermissions(actor.role) },
    target: accounts.find(({ id }) => id === targetId),
  };
}

function activeSessions(targetId: string) {
  return and(eq(session.userId, targetId), gt(session.expiresAt, sql`statement_timestamp()`));
}

export function createAccountRepository(db: Database) {
  return {
    async find(id: string): Promise<StoredAccount | undefined> {
      const [account] = await db.select(accountFields).from(user).where(eq(user.id, id));
      return account;
    },
    async list({ cursor, limit: requested, query, role, verification }: DirectoryListInput) {
      const limit = requested ?? (await directoryConfig(db)).pageSize;
      const accounts = await db
        .select(accountFields)
        .from(user)
        .where(
          and(
            cursor ? gt(user.id, cursor) : undefined,
            role ? eq(user.role, role) : undefined,
            verification ? eq(user.emailVerified, verification === "verified") : undefined,
            query
              ? or(
                  sql`strpos(lower(${user.name}), lower(${query})) > 0`,
                  sql`strpos(lower(${user.email}), lower(${query})) > 0`,
                )
              : undefined,
          ),
        )
        .orderBy(asc(user.id))
        .limit(limit + 1);
      const items = accounts.slice(0, limit);
      return {
        items,
        nextCursor: accounts.length > limit ? (items.at(-1)?.id ?? null) : null,
      };
    },
    async details(id: string): Promise<AccountDetails | undefined> {
      const [profile] = await db
        .select({ ...accountFields, createdAt: user.createdAt, emailVerified: user.emailVerified })
        .from(user)
        .where(eq(user.id, id));
      if (!profile) return;

      const [methods, [active]] = await Promise.all([
        db
          .selectDistinct({ provider: account.providerId })
          .from(account)
          .where(eq(account.userId, id))
          .orderBy(asc(account.providerId)),
        db.select({ total: count() }).from(session).where(activeSessions(id)),
      ]);
      return {
        ...profile,
        createdAt: profile.createdAt.toISOString(),
        signInMethods: methods.map(({ provider }) => provider),
        activeSessions: active?.total ?? 0,
      };
    },
    setRole(actorId: string, targetId: string, role: AccountRole) {
      return db.transaction(async (tx) => {
        // Lock in a consistent order so concurrent administrators cannot demote each other.
        const { actor, target } = await lockAccounts(tx, actorId, targetId);
        if (!actor || !canAssignAccountRole(actor, targetId))
          return { status: "forbidden" } as const;
        if (!target) return { status: "not_found" } as const;
        if (target.role !== role) {
          await tx.update(user).set({ role }).where(eq(user.id, targetId));
          await recordAdminAudit(tx, actorId, {
            action: "account.role_changed",
            targetId,
            before: target.role,
            after: role,
          });
        }
        return { status: "ok", account: { ...target, role } } as const;
      });
    },
    revokeSessions(actorId: string, targetId: string) {
      return db.transaction(async (tx) => {
        const { actor, target } = await lockAccounts(tx, actorId, targetId);
        if (!actor || !canRevokeAccountSessions(actor, targetId))
          return { status: "forbidden" } as const;
        if (!target) return { status: "not_found" } as const;

        const deleted = await tx
          .delete(session)
          .where(activeSessions(targetId))
          .returning({ token: session.token });
        const revoked = deleted.length;
        if (revoked) {
          await recordAdminAudit(tx, actorId, {
            action: "account.sessions_revoked",
            targetId,
            count: revoked,
          });
        }
        return {
          status: "ok",
          value: { revoked },
          tokens: deleted.map((row) => row.token),
        } as const;
      });
    },
    requestSignInLink(actorId: string, targetId: string) {
      return db.transaction(async (tx) => {
        const { actor, target } = await lockAccounts(tx, actorId, targetId);
        if (!actor?.permissions.includes("accounts.sign_in_links.send"))
          return { status: "forbidden" } as const;
        if (!target) return { status: "not_found" } as const;

        const [recent] = await tx
          .select({ id: adminAuditLog.id })
          .from(adminAuditLog)
          .where(
            and(
              eq(sql<string>`${adminAuditLog.event}->>'action'`, signInLinkRequested),
              eq(sql<string>`${adminAuditLog.event}->>'targetId'`, targetId),
              gt(adminAuditLog.createdAt, sql`statement_timestamp() - interval '1 minute'`),
            ),
          )
          .limit(1);
        if (recent) return { status: "rate_limited" } as const;
        await recordAdminAudit(tx, actorId, { action: signInLinkRequested, targetId });
        return { status: "ok", email: target.email } as const;
      });
    },
    async isLastAdmin(id: string) {
      const admins = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.role, "admin"))
        .limit(2);
      return admins.length === 1 && admins[0]?.id === id;
    },
    deleteAccount(id: string) {
      return db.transaction(async (tx) => {
        // Lock every administrator and the target account in ascending ID order
        // (matching lockAccounts) so concurrent self-deletes or demotions cannot remove the last admin.
        const locked = await tx
          .select({ id: user.id, role: user.role })
          .from(user)
          .where(or(eq(user.role, "admin"), eq(user.id, id)))
          .orderBy(asc(user.id))
          .for("update");
        const target = locked.find((row) => row.id === id);
        if (!target) return "not_found" as const;
        if (target.role === "admin" && !locked.some((row) => row.id !== id && row.role === "admin"))
          return "last_admin" as const;

        const files = await tx
          .select({ id: personalFile.id })
          .from(personalFile)
          .where(eq(personalFile.userId, id));
        if (files.length) {
          await tx
            .insert(pendingFileDeletion)
            .values(files.map((row) => ({ storageKey: fileStorageKey(row.id) })))
            .onConflictDoNothing();
        }
        await tx.delete(user).where(eq(user.id, id));
        return "deleted" as const;
      });
    },
  };
}
