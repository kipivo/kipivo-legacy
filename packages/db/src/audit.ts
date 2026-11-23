import type { AuditEvent, AuditListInput, AuditPage } from "@kipivo/admin/audit";
import { hasPermission } from "@kipivo/rbac";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "./factory";
import { adminAuditLog, user } from "./schema";

const target = alias(user, "audit_target");

export async function recordAdminAudit(
  tx: Pick<Database, "insert">,
  actorId: string,
  event: AuditEvent,
) {
  await tx.insert(adminAuditLog).values({ actorId, event });
}

export function createAuditRepository(db: Database) {
  return {
    list(actorId: string, { action, cursor, limit = 25 }: AuditListInput) {
      return db.transaction(async (tx) => {
        const [actor] = await tx
          .select({ role: user.role })
          .from(user)
          .where(eq(user.id, actorId))
          .for("share");
        if (!actor || !hasPermission(actor.role, "audit.read"))
          return { status: "forbidden" } as const;

        const rows = await tx
          .select({
            id: adminAuditLog.id,
            actorId: adminAuditLog.actorId,
            actorName: user.name,
            targetName: target.name,
            createdAt: adminAuditLog.createdAt,
            event: adminAuditLog.event,
          })
          .from(adminAuditLog)
          .leftJoin(user, eq(user.id, adminAuditLog.actorId))
          .leftJoin(target, eq(target.id, sql<string>`${adminAuditLog.event}->>'targetId'`))
          .where(
            and(
              action ? sql`${adminAuditLog.event}->>'action' = ${action}` : undefined,
              cursor ? lt(adminAuditLog.id, BigInt(cursor)) : undefined,
            ),
          )
          .orderBy(desc(adminAuditLog.id))
          .limit(limit + 1);

        const items = rows.slice(0, limit).map((row) => ({
          ...row,
          id: row.id.toString(),
          createdAt: row.createdAt.toISOString(),
        }));
        const value: AuditPage = {
          items,
          nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
        };
        return { status: "ok", value } as const;
      });
    },
  };
}
