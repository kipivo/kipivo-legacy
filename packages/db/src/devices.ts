import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { session } from "./schema";

function activeDevices(userId: string) {
  return and(eq(session.userId, userId), gt(session.expiresAt, sql`statement_timestamp()`));
}

export function createDeviceRepository(db: Database) {
  return {
    list(userId: string, currentId: string) {
      return db
        .select({ id: session.id, userAgent: session.userAgent, expiresAt: session.expiresAt })
        .from(session)
        .where(activeDevices(userId))
        .orderBy(desc(eq(session.id, currentId)), desc(session.createdAt), session.id);
    },
    revocationTargets(userId: string, currentId: string, targetId?: string) {
      return db
        .select({ token: session.token })
        .from(session)
        .where(
          and(
            activeDevices(userId),
            ne(session.id, currentId),
            targetId === undefined ? undefined : eq(session.id, targetId),
          ),
        );
    },
  };
}
